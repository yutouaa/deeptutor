import assert from "node:assert/strict";
import test from "node:test";
import { createKnowledgeBase } from "../features/knowledge/api/client";

test("student KB upload omits service overrides while preserving files and relative paths", async () => {
  const original = globalThis.fetch;
  let form: FormData | null = null;
  globalThis.fetch = async (_url, init) => {
    form = init?.body as FormData;
    return new Response(JSON.stringify({ task_id: "fixture-task" }), { headers: { "Content-Type": "application/json" } });
  };
  const file = new File(["fixture"], "notes.md", { type: "text/markdown" });
  Object.defineProperty(file, "webkitRelativePath", { value: "course/notes.md" });
  try {
    await createKnowledgeBase({ name: "student-kb", files: [file] });
    const captured = form! as FormData;
    assert.equal(captured.get("name"), "student-kb");
    assert.equal(captured.get("rel_paths"), "course/notes.md");
    assert.equal((captured.get("files") as File).name, "notes.md");
    for (const field of ["rag_provider", "pageindex_mode", "search_mode", "indexing_llm", "embedding_model"]) assert.equal(captured.has(field), false);
    await createKnowledgeBase({ name: "admin-kb", provider: "pageindex", pageindexMode: "flash", searchMode: "tree", embeddingModel: { profile_id: "embedding", model_id: "model" }, storageWorkspaceId: "workspace", files: [file] });
    const admin = form! as FormData;
    assert.equal(admin.get("rag_provider"), "pageindex");
    assert.equal(admin.get("pageindex_mode"), "flash");
    assert.equal(admin.get("search_mode"), "tree");
    assert.equal(admin.get("storage_workspace_id"), "workspace");
    assert.deepEqual(JSON.parse(String(admin.get("embedding_model"))), { profile_id: "embedding", model_id: "model" });
    assert.equal(admin.get("rel_paths"), "course/notes.md");
  } finally { globalThis.fetch = original; }
});
