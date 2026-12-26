// One tap (or deep link) can start a read before the conversation pane mounts.
// Consume it once. Never reuse history on a later visit or mark a preview read.
export function createConversationOpener<T>(load: (id: string) => PromiseLike<T>) {
  let pending: { id: string; result: Promise<T> } | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    clearTimeout(expiry);
    pending = undefined;
  }
  return {
    start(id: string) {
      if (pending?.id === id) return;
      clear();
      const result = Promise.resolve(load(id));
      pending = { id, result };
      expiry = setTimeout(clear, 1500);
      void result.catch(() => { if (pending?.result === result) clear(); });
    },
    take(id: string) {
      if (pending?.id !== id) return;
      const result = pending.result;
      clear();
      return result;
    },
    clear,
  };
}
