// Static asset worker for the Halftone Studio web app. Client-side routes fall back to index.html.
export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
