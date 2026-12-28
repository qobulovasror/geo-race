/** Answers at our own domain and passes everything, WebSocket too, to the game server. */
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    return fetch(new Request(new URL(url.pathname + url.search, env.SERVER), request));
  },
};
