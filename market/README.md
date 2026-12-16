# Plugin market index

This directory is a [DeepSeek Harness plugin-market index](https://github.com/deepseek-ai) so
`dsh-glm-quota` can appear in the **Discover** tab of any Harness profile.

## Files

- `index.json` — the index (format 1), listing `dsh-glm-quota` with its npm source.
- `icons/glm-quota.svg` — the card icon, referenced by the relative `icon` path.

## Publish

1. Publish the npm package first — the index installs from npm
   (`dsh plugin add dsh-glm-quota`), so a version listed here must exist there.
   After publishing, update `publishTimestamp` to the real publish time.
2. Serve this directory over HTTPS. The easiest way with the repo you already
   have: GitHub → **Settings → Pages → Deploy from a branch → `main` / `(root)`**.
   The index URL is then:

   ```
   https://zentrix566.github.io/zhipu-usage/market/index.json
   ```

3. In Harness: **Plugins → Experimental plugins → Custom plugin indexes** on,
   then **Discover → Add index source**, and paste that URL.

When you publish a new npm version, add one `versions[]` entry with the new
version and timestamp (keep older entries so users can roll back).
