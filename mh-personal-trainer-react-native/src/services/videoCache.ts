import { Directory, File, Paths } from 'expo-file-system';

const videoCache = new Map<string, string>();

function hashString(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString();
}

function getFileExtension(url: string) {
  const clean = url.split('?')[0];
  const parts = clean.split('.');
  if (parts.length < 2) return 'mp4';
  const ext = parts.pop() || 'mp4';
  return ext.toLowerCase();
}

async function ensureVideoCacheDir() {
  const directory = new Directory(Paths.cache, 'videos');
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  return directory;
}

export async function getCachedVideoUri(url: string): Promise<string | null> {
  if (!url) return null;
  if (videoCache.has(url)) return videoCache.get(url) || null;
  const baseDir = await ensureVideoCacheDir();
  const extension = getFileExtension(url);
  const fileName = `${hashString(url)}.${extension}`;
  const cachedFile = new File(baseDir, fileName);
  if (!cachedFile.exists) await File.downloadFileAsync(url, cachedFile);
  const fileUri = cachedFile.uri;
  videoCache.set(url, fileUri);
  return fileUri;
}
