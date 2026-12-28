// Gives the server a free https://NAME.ACCOUNT.workers.dev address through its tunnel, until it has its own domain
export default {
  fetch(request, env) {
    const { pathname, search } = new URL(request.url);
    const forward = new Request("http://api:8787" + pathname + search, request);
    // The server limits sign-in attempts per address, so a caller must not choose it
    forward.headers.set(
      "x-forwarded-for",
      request.headers.get("cf-connecting-ip"),
    );
    return env.API.fetch(forward);
  },
};
