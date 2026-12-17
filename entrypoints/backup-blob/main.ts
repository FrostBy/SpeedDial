navigator.serviceWorker.addEventListener('message', ({ data, ports: [reply] }) => {
  if (!(data instanceof Blob) || !reply) return;
  try {
    const url = URL.createObjectURL(data);
    // Release the snapshot even if the worker stops before closing this document.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    reply.postMessage(url);
  } catch {
    reply.postMessage(null);
  } finally {
    reply.close();
  }
});
