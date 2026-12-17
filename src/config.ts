/**
 * Build-time configuration for links that point back at the project's own repository.
 *
 * `VITE_GITHUB_REPO` is "owner/name". The GitHub Actions workflows set it to the repository being built, so a
 * deployed site or desktop build links to its own Releases page. Local builds leave it empty and the download
 * dialog simply explains that no installer has been published yet.
 */
const raw = typeof import.meta.env.VITE_GITHUB_REPO === 'string' ? import.meta.env.VITE_GITHUB_REPO.trim() : '';

/** "owner/name" when configured and well-formed, otherwise an empty string. */
export const GITHUB_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(raw) ? raw : '';

/** Releases page of the project, or '' when the repository is unknown. */
export const RELEASES_URL = GITHUB_REPO ? `https://github.com/${GITHUB_REPO}/releases/latest` : '';
