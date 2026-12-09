"""Independent semantic layout and equally weighted density surfaces."""
from collections import Counter
from itertools import combinations
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial.distance import pdist
from scipy.optimize import least_squares
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.preprocessing import normalize

N = 128
EXTENT = 13.6
STEP = 2 * EXTENT / (N - 1)

def project(vectors, count):
    # Cluster in embedding space. Fit a planar layout to the inter-cluster distances,
    # then project local variation within each neighborhood.
    centered = normalize(vectors - vectors.mean(axis=0))
    fit = KMeans(n_clusters=count, random_state=42, n_init=6).fit(centered)
    labels = fit.labels_
    centers = normalize(fit.cluster_centers_)
    distances = pdist(centers)
    target = 4.1 + 10 * (distances - distances.min()) / max(.01, np.ptp(distances))
    def residual(flat):
        actual = pdist(flat.reshape(-1, 2))
        return np.r_[actual-target, 7 * np.minimum(actual-4.6, 0)]
    initial = PCA(n_components=2,random_state=42).fit_transform(centers)
    points = least_squares(residual, initial.flatten()*8, max_nfev=150).x.reshape(-1,2)
    points -= (points.max(axis=0)+points.min(axis=0))/2
    points *= 7.8/np.max(abs(points))
    xy = np.zeros_like(vectors[:, :2])
    similarities = centered @ centers.T
    for i in range(count):
        mask = labels == i
        local = PCA(n_components=2, random_state=42).fit_transform(centered[mask])
        local /= np.maximum(local.std(axis=0), .001)
        weights = np.exp(9 * similarities[mask])
        pull = weights @ points / weights.sum(axis=1,keepdims=True)
        pull -= pull.mean(axis=0)
        scale = np.clip((mask.mean()*count)**.2,.82,1.2)
        delta = local * [.97,.77] * scale + .35 * pull
        xy[mask] = points[i] + delta / np.maximum(1,np.linalg.norm(delta,axis=1,keepdims=True)/3.1)
    return labels,xy,similarities,centers

def density(xy, sigma):
    hist = np.histogram2d(xy[:,1],xy[:,0],bins=N, range=[[-EXTENT-STEP/2, EXTENT+STEP/2]]*2)[0]
    return gaussian_filter(hist,sigma/STEP,mode="constant")

def sample(grid,xy):
    return map_coordinates(grid, ((xy[:,::-1]+EXTENT)/STEP).T,order=1)

def point(xy,z):
    return dict(x=round(float(xy[0]),3),y=round(float(xy[1]),3),z=round(float(z),3))

def field(xy,heights,papers):
    new = np.array([p["venue"]=="iclr" for p in papers])
    contrast = bool(0 < new.sum() < len(xy))
    if contrast:
        values = density(xy[new],1.2)/new.sum() - density(xy[~new],1.2)/(~new).sum()
    else:
        values = density(xy,1.2)
    values /= np.max(abs(values)) + 1e-12
    dy, dx = np.gradient(values, STEP)
    arrows = []
    for y in range(10,N-10,7):
        for x in range(10,N-10,7):
            magnitude = np.hypot(dx[y,x],dy[y,x])
            if magnitude < .065 or heights[y,x] < .07:
                continue
            p = point([x*STEP-EXTENT,y*STEP-EXTENT],heights[y,x])
            arrows.append(dict(**p, dx=round(float(dx[y,x]),4),dy=round(float(dy[y,x]),4),
                               magnitude=round(float(magnitude),3),surge=round(float(values[y,x]),3)))
    return arrows,contrast

def bridges(peaks,centers,heights,xy,labels,similarities,papers):
    edges = []
    for a,b in combinations(range(len(peaks)),2):
        spine = np.linspace(peaks[a],peaks[b],41)[7:-7]
        curve = sample(heights,spine)
        low = curve.argmin()
        p = spine[low]
        ratio = curve[low] / max(.01,min(sample(heights,np.array([peaks[a],peaks[b]]))))
        if ratio > .85:
            continue
        similarity = float(centers[a] @ centers[b])
        distance = np.linalg.norm(peaks[a]-peaks[b])
        # Rank papers close to both topic centroids, independent of projection artifacts.
        score = np.minimum(similarities[:,a],similarities[:,b])
        candidates = np.where((labels==a)|(labels==b))[0]
        evidence = candidates[np.argsort(-score[candidates])[:5]]
        edges.append(dict(id=f"p{a}-{b}",from_cluster=a,to_cluster=b,
                          saddle=point(p,curve[low]),valley_ratio=round(float(ratio),3),
                          similarity=round(similarity,3),local_papers=int((np.linalg.norm(xy-p,axis=1)<1.25).sum()),
                          papers=[papers[j]["id"] for j in evidence],
                          rank=similarity-.045*distance-.08*ratio))
    result = []
    for edge in sorted(edges,key=lambda e:-e["rank"]):
        if len(result)>=min(8,len(peaks)-1):
            break
        loc = edge["saddle"]
        if any(np.hypot(loc["x"]-q["saddle"]["x"],loc["y"]-q["saddle"]["y"])<1.7 for q in result):
            continue
        del edge["rank"]
        result.append(edge)
    return result

def build(key,papers,vectors):
    count = 12 if key=="all" else (10 if len(papers)>3000 else min(8,max(4,round(np.sqrt(len(papers)/6)))))
    labels,xy,similarities,centers = project(vectors,count)
    raw = density(xy,.8)
    heights = 3.6*np.maximum(0,(raw/raw.max()-.012)/.988)**.61
    z = sample(heights,xy)
    peaks,clusters,rows = [],[],[]
    for i in range(count):
        indices = np.where(labels==i)[0]
        order = indices[np.argsort(-similarities[indices,i])]
        peak = indices[np.argmax(z[indices])]
        peaks.append(xy[peak])
        clusters.append(dict(id=i,total_papers=len(indices),summit=point(xy[peak],z[peak]),
                             sources=dict(Counter(papers[j]["venue"] for j in indices)),
                             representatives=[papers[j]["id"] for j in order[:12]]))
        for j in order:
            p = papers[j]
            rows.append(dict(id=p["id"],title=p["title"],venue=p["venue"],level=p["level"],
                             ratings=p.get("ratings",[]),cluster_id=i,px=round(float(xy[j,0]),3),
                             py=round(float(xy[j,1]),3),pz=round(float(z[j]),3)))
    passes = bridges(peaks,centers,heights,xy,labels,similarities,papers)
    arrows,contrast = field(xy,heights,papers)
    return dict(meta=dict(key=key,total_papers=len(papers),contrast=contrast,
                          counts=dict(Counter(p["venue"] for p in papers))),
                papers=rows,clusters=clusters,passes=passes,gradient_arrows=arrows,
                terrain=dict(grid_size=N,extent=EXTENT,max_height=3.6,heights=heights.round(3).tolist()))
