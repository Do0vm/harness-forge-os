---
title: RAG lab walkthrough (ChromaDB + sentence-transformers + Flask)
owner: forge-copilot
updated: 2026-12-14
tags: rag, lab, chromadb, embeddings, chunking, flask, virtual environment
---
# RAG lab walkthrough

Based on the user's lab screenshots (an 11-question "Introduction to RAG" lab on a Linux VM, working in /root, with a fictional TechCorp document vault). Commands are shown as the lab gives them; explanations and fixes are added.

## Task 1 - set up the development environment
```bash
cd /root && mkdir -p rag-project && cd rag-project
python3 -m venv venv && source venv/bin/activate
pip install uv && uv pip install chromadb sentence-transformers openai flask
echo "READY" > /root/rag-setup-complete.txt
```
- ChromaDB = vector database, sentence-transformers = embedding models, Flask = web server, openai = client library for an OpenAI-compatible LLM API (the lab's assistant answers with DeepSeek).
- If `source` fails, the shell is sh: use `. venv/bin/activate`.
- If `uv` is not found after installing it, use `python -m uv pip install ...`.
- Check: `python -c "import chromadb, sentence_transformers, flask; print('ok')"`.

## Task 2 - explore the document vault
```bash
cd /root/techcorp-docs
ls -la
find . -name "*.md" | wc -l
find . -name "*.md" | wc -l > /root/doc-count.txt
```
Folders: employee-handbook (pet-policy, remote-work-policy, benefits-overview), product-specs (cloudsync-pro, datavault), meeting-notes (q3-planning-meeting, product-launch-review), customer-faqs (general-faqs). Always look at the data before building retrieval.

## Task 3 - initialize the vector database
`cd /root/rag-project && python init_vectordb.py`. Typical content:
```python
import chromadb
client = chromadb.PersistentClient(path="./chroma_db")          # data survives restarts
collection = client.get_or_create_collection(name="techcorp_docs", metadata={"hnsw:space": "cosine"})
print(collection.count())
```
Checks: the script exists and the chroma_db folder was created. Use get_or_create_collection so re-running does not fail with "collection already exists".

## Task 4 - chunking strategy
Split documents into ~500-character chunks with ~100 characters of overlap so a sentence cut at a boundary still appears whole in one chunk. Too small = no context; too big = blurry embeddings and wasted prompt space. (The lab's "40% better accuracy" figure is the lab's claim, not a general rule: measure on your own questions.)

## Task 5 - embeddings
all-MiniLM-L6-v2 turns text into a 384-dimensional vector. Similar meaning -> vectors point the same way (cosine similarity close to 1): "Pets permitted" vs "Dogs allowed" scores high, "Remote work" vs "Dogs allowed" low.
```python
from sentence_transformers import SentenceTransformer
m = SentenceTransformer("all-MiniLM-L6-v2")
v = m.encode(["Dogs allowed on Fridays"]); print(v.shape)   # (1, 384)
```

## Task 6 - load the documents
Chunk every .md file, embed, and add with ids and metadata (source file):
```python
collection.add(ids=ids, documents=chunks, metadatas=[{"source": s} for s in sources], embeddings=vectors)
```
Ids must be unique. Re-running add with the same ids raises or duplicates depending on version: use `upsert` to re-load.

## Task 7 - semantic search
```python
res = collection.query(query_texts=["Can I bring my dog to work?"], n_results=3)
```
Note: query_texts uses the collection's embedding function. If you added your own embeddings, embed the query with the SAME model and use `query_embeddings=`. Mixing models gives "dimension mismatch" errors or nonsense results.

## Task 8 - full RAG pipeline
1. Retrieval: question -> vector -> top 3 chunks. 2. Augmentation: build a prompt "Answer only from these documents: ... Question: ...". 3. Generation: the LLM answers and cites the source file.

## Task 9 - launch the assistant
```bash
cd /root/rag-assistant
python app.py          # Flask on port 5252; wait ~2 minutes for the vector DB to initialise
```
Ask "Are pets allowed in the office?" -> retrieves pet-policy.md -> "Yes, dogs are allowed on Fridays".

## Common lab failures
| Symptom | Likely cause | Fix |
|---|---|---|
| ModuleNotFoundError | venv not active in this terminal | `source venv/bin/activate`, then rerun |
| Search returns nothing | collection empty / different path | `print(collection.count())`; same PersistentClient path everywhere |
| Dimension mismatch | collection built with another embedding model | delete the chroma_db folder (or use a new collection) and reload |
| Slow first run | model download | wait, or pre-download; set HF_HOME |
| Flask page does not open | listening on 127.0.0.1 inside the VM, or wrong port | `host="0.0.0.0"`, check the lab's port/URL instructions |
| LLM errors 401 | API key env var missing | export the key in the same shell before `python app.py` |
| sqlite3 version error | old sqlite on the VM | pysqlite3-binary workaround (see troubleshooting doc) |

## How this maps to the Forge
The Forge's RAG page does the same steps locally: chunk (700 chars / 120 overlap by default), embed (hash, Ollama nomic-embed-text or Voyage), hybrid search (BM25 + cosine with RRF), plus things the lab skips: sensitivity labels, role limits, stale/superseded documents, quarantine of injected text and lineage per answer.
