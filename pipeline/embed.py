"""Cache semantic vectors once for all seven maps."""
from pathlib import Path
import hashlib
import sys
import os
import numpy as np
import torch
from sentence_transformers import SentenceTransformer
from corpus import load

def encode(papers, directory):
    texts = [p["title"] + ". " + p["abstract"] for p in papers]
    fingerprint = hashlib.sha256("\n".join(texts).encode()).hexdigest()
    path = directory / ("minilm-" + fingerprint + ".npy")
    if path.exists():
        return np.load(path)
    torch.set_num_threads(5)
    model = SentenceTransformer(os.getenv("ATLAS_ENCODER", "sentence-transformers/all-MiniLM-L6-v2"))
    model.max_seq_length = 192
    print("Encoding", len(texts), model.device, flush=True)
    vectors = []
    for start in range(0, len(texts), 1024):
        vectors.append(model.encode(texts[start:start+1024], batch_size=64, normalize_embeddings=True, show_progress_bar=False))
        print(start+len(vectors[-1]),flush=True)
    data = np.concatenate(vectors)
    if not np.isfinite(data).all():
        raise ValueError("Non-finite embeddings")
    np.save(path, data)
    return data

if __name__ == "__main__":
    directory = Path(sys.argv[1])
    encode(load(directory), directory)
