import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Timestamp,
} from 'firebase/firestore';
import type {
  Playlist,
  PlaylistItem,
  SearchHistoryItem,
  SkipCategory,
  SkipSegment,
  UserPreferences,
  VideoItem,
  WatchHistoryItem,
} from '../types';
import { DEFAULT_PREFERENCES, SKIP_CATEGORY_META } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  clampString,
  isAllowedImageHost,
  isValidVideoId,
  LIMITS,
  makeSafeCustomSkipId,
  makeSafePlaylistId,
  makeSafeSearchId,
  makeSafeWatchId,
  sanitizeNumber,
  sanitizeSkipCategories,
  sanitizeThumbnailUrl,
} from './validation';
import { isValidCustomCover } from './imageUpload';

const LOCAL_KEYS = {
  prefs: 'corto_prefs_v1',
  watch: 'corto_watch_history_v1',
  search: 'corto_search_history_v1',
  customSkips: 'corto_custom_skips_v1',
  playlists: 'corto_playlists_v1',
} as const;

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable
  }
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return Date.now();
}

/* -------------------------------------------------------------------------- */
/* Local Guest Storage Helpers                                                */
/* -------------------------------------------------------------------------- */

export function loadLocalPreferences(): UserPreferences {
  const stored = readLocal<Partial<UserPreferences>>(LOCAL_KEYS.prefs, {});
  return {
    autoSkipEnabled:
      typeof stored.autoSkipEnabled === 'boolean'
        ? stored.autoSkipEnabled
        : DEFAULT_PREFERENCES.autoSkipEnabled,
    privacyEmbed:
      typeof stored.privacyEmbed === 'boolean'
        ? stored.privacyEmbed
        : DEFAULT_PREFERENCES.privacyEmbed,
    skipCategories: Array.isArray(stored.skipCategories)
      ? sanitizeSkipCategories(stored.skipCategories)
      : DEFAULT_PREFERENCES.skipCategories,
    playbackRate: sanitizeNumber(stored.playbackRate, 0.25, 2, 1),
    totalSecondsSkipped: sanitizeNumber(stored.totalSecondsSkipped, 0, 99999999, 0),
    totalSegmentsSkipped: sanitizeNumber(stored.totalSegmentsSkipped, 0, 99999999, 0),
  };
}

export function saveLocalPreferences(prefs: UserPreferences): void {
  writeLocal(LOCAL_KEYS.prefs, prefs);
}

export function loadLocalWatchHistory(): WatchHistoryItem[] {
  const raw = readLocal<unknown>(LOCAL_KEYS.watch, []);
  if (!Array.isArray(raw)) return [];
  const clean: WatchHistoryItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Partial<WatchHistoryItem>;
    const videoId = String(item.videoId || '');
    if (!isValidVideoId(videoId)) continue;
    clean.push({
      id: clampString(String(item.id || `local_${videoId}`), LIMITS.idMaxLength, `local_${videoId}`),
      videoId,
      title: clampString(String(item.title || `Vídeo ${videoId}`), LIMITS.titleMaxLength, `Vídeo ${videoId}`),
      channelName: clampString(String(item.channelName || 'Canal do YouTube'), LIMITS.channelMaxLength, 'Canal do YouTube'),
      thumbnail: sanitizeThumbnailUrl(videoId, typeof item.thumbnail === 'string' ? item.thumbnail : ''),
      duration: clampString(String(item.duration || ''), LIMITS.durationMaxLength, ''),
      durationSeconds: sanitizeNumber(item.durationSeconds, 0, LIMITS.maxSeconds, 0),
      folder: clampString(String(item.folder || 'Assistidos'), LIMITS.folderMaxLength, 'Assistidos'),
      note: clampString(String(item.note || ''), LIMITS.noteMaxLength, ''),
      favorite: Boolean(item.favorite),
      watchCount: sanitizeNumber(item.watchCount, 1, 100000, 1),
      skippedSeconds: sanitizeNumber(item.skippedSeconds, 0, LIMITS.maxSeconds, 0),
      skippedCount: sanitizeNumber(item.skippedCount, 0, 100000, 0),
      watchedAtMs: sanitizeNumber(item.watchedAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
    });
  }
  return clean.sort((a, b) => b.watchedAtMs - a.watchedAtMs);
}

export function saveLocalWatchHistory(items: WatchHistoryItem[]): void {
  writeLocal(LOCAL_KEYS.watch, items.slice(0, 150));
}

export function loadLocalSearchHistory(): SearchHistoryItem[] {
  const raw = readLocal<unknown>(LOCAL_KEYS.search, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is SearchHistoryItem => Boolean(entry && typeof entry === 'object'))
    .map((item) => ({
      id: clampString(String(item.id || ''), LIMITS.idMaxLength, String(Date.now())),
      query: clampString(String(item.query || ''), LIMITS.queryMaxLength, ''),
      resultCount: sanitizeNumber(item.resultCount, 0, 1000, 0),
      pinned: Boolean(item.pinned),
      searchedAtMs: sanitizeNumber(item.searchedAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
    }))
    .filter((item) => item.query.length > 0)
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.searchedAtMs - a.searchedAtMs;
    });
}

export function saveLocalSearchHistory(items: SearchHistoryItem[]): void {
  writeLocal(LOCAL_KEYS.search, items.slice(0, 100));
}

export function loadLocalCustomSkips(videoId: string): SkipSegment[] {
  if (!isValidVideoId(videoId)) return [];
  const all = readLocal<Record<string, unknown>>(LOCAL_KEYS.customSkips, {});
  if (!all || typeof all !== 'object' || !Array.isArray(all[videoId])) return [];
  return (all[videoId] as unknown[])
    .filter((s): s is SkipSegment => Boolean(s && typeof s === 'object'))
    .map((s) => {
      const startTime = sanitizeNumber(s.startTime, 0, LIMITS.maxSeconds, 0);
      const endTime = sanitizeNumber(s.endTime, startTime + 0.5, LIMITS.maxSeconds, startTime + 0.5);
      const category = (s.category in SKIP_CATEGORY_META ? s.category : 'sponsor') as SkipCategory;
      return {
        id: clampString(String(s.id || ''), LIMITS.idMaxLength, `custom_${startTime}`),
        startTime,
        endTime,
        category,
        label: clampString(String(s.label || SKIP_CATEGORY_META[category].label), LIMITS.labelMaxLength, SKIP_CATEGORY_META[category].label),
        source: 'custom' as const,
      };
    });
}

export function saveLocalCustomSkips(videoId: string, segments: SkipSegment[]): void {
  if (!isValidVideoId(videoId)) return;
  const all = readLocal<Record<string, SkipSegment[]>>(LOCAL_KEYS.customSkips, {});
  all[videoId] = segments.slice(0, 50);
  writeLocal(LOCAL_KEYS.customSkips, all);
}

export function loadLocalPlaylists(): Playlist[] {
  const raw = readLocal<unknown>(LOCAL_KEYS.playlists, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p): p is Playlist => Boolean(p && typeof p === 'object'))
    .map((p) => {
      const rawCustom = typeof p.customCover === 'string' ? p.customCover : '';
      const cleanItems: PlaylistItem[] = Array.isArray(p.items)
        ? p.items
            .filter((item): item is PlaylistItem => Boolean(item && typeof item === 'object' && isValidVideoId(String(item.videoId || ''))))
            .map((item) => ({
              id: clampString(String(item.id || item.videoId), LIMITS.idMaxLength, item.videoId),
              videoId: item.videoId,
              title: clampString(String(item.title || `Vídeo ${item.videoId}`), LIMITS.titleMaxLength, `Vídeo ${item.videoId}`),
              channelName: clampString(String(item.channelName || 'Canal do YouTube'), LIMITS.channelMaxLength, 'Canal do YouTube'),
              thumbnail: sanitizeThumbnailUrl(item.videoId, typeof item.thumbnail === 'string' ? item.thumbnail : ''),
              duration: clampString(String(item.duration || ''), LIMITS.durationMaxLength, ''),
              durationSeconds: sanitizeNumber(item.durationSeconds, 0, LIMITS.maxSeconds, 0),
              position: sanitizeNumber(item.position, 0, 1000000, 0),
              addedAtMs: sanitizeNumber(item.addedAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
            }))
            .sort((a, b) => a.position - b.position)
        : [];
      return {
        id: clampString(String(p.id || ''), LIMITS.idMaxLength, `pl_${Date.now()}`),
        name: clampString(String(p.name || 'Playlist'), LIMITS.playlistNameMaxLength, 'Playlist'),
        description: clampString(String(p.description || ''), LIMITS.playlistDescMaxLength, ''),
        coverThumbnail: sanitizeCoverThumbnail(typeof p.coverThumbnail === 'string' ? p.coverThumbnail : ''),
        customCover: isValidCustomCover(rawCustom) ? rawCustom : '',
        itemCount: cleanItems.length,
        createdAtMs: sanitizeNumber(p.createdAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
        updatedAtMs: sanitizeNumber(p.updatedAtMs, 0, Number.MAX_SAFE_INTEGER, Date.now()),
        items: cleanItems,
      };
    })
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function saveLocalPlaylists(playlists: Playlist[]): void {
  writeLocal(LOCAL_KEYS.playlists, playlists.slice(0, 50));
}

/* -------------------------------------------------------------------------- */
/* Firestore Authenticated Helpers                                            */
/* -------------------------------------------------------------------------- */

export async function fetchUserPreferences(uid: string): Promise<UserPreferences> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) {
      return { ...DEFAULT_PREFERENCES };
    }
    const data = snap.data();
    return {
      autoSkipEnabled:
        typeof data.autoSkipEnabled === 'boolean'
          ? data.autoSkipEnabled
          : DEFAULT_PREFERENCES.autoSkipEnabled,
      privacyEmbed:
        typeof data.privacyEmbed === 'boolean'
          ? data.privacyEmbed
          : DEFAULT_PREFERENCES.privacyEmbed,
      skipCategories: sanitizeSkipCategories(data.skipCategories),
      playbackRate: sanitizeNumber(data.playbackRate, 0.25, 2, 1),
      totalSecondsSkipped: sanitizeNumber(data.totalSecondsSkipped, 0, 99999999, 0),
      totalSegmentsSkipped: sanitizeNumber(data.totalSegmentsSkipped, 0, 99999999, 0),
      favoriteGenres: Array.isArray(data.favoriteGenres)
        ? data.favoriteGenres.filter((g): g is string => typeof g === 'string').slice(0, 12)
        : undefined,
      favoriteArtists: Array.isArray(data.favoriteArtists)
        ? data.favoriteArtists.filter((a): a is string => typeof a === 'string').slice(0, 16)
        : undefined,
      musicOnboardingDone:
        typeof data.musicOnboardingDone === 'boolean' ? data.musicOnboardingDone : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function persistUserPreferences(
  uid: string,
  prefs: UserPreferences,
  isNewDoc?: boolean
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const payload: Record<string, unknown> = {
    ownerId: uid,
    autoSkipEnabled: Boolean(prefs.autoSkipEnabled),
    privacyEmbed: Boolean(prefs.privacyEmbed),
    skipCategories: sanitizeSkipCategories(prefs.skipCategories),
    playbackRate: sanitizeNumber(prefs.playbackRate, 0.25, 2, 1),
    totalSecondsSkipped: sanitizeNumber(prefs.totalSecondsSkipped, 0, 99999999, 0),
    totalSegmentsSkipped: sanitizeNumber(prefs.totalSegmentsSkipped, 0, 99999999, 0),
  };

  if (Array.isArray(prefs.favoriteGenres)) {
    payload.favoriteGenres = prefs.favoriteGenres
      .filter((g): g is string => typeof g === 'string')
      .map((g) => g.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);
  }
  if (Array.isArray(prefs.favoriteArtists)) {
    payload.favoriteArtists = prefs.favoriteArtists
      .filter((a): a is string => typeof a === 'string')
      .map((a) => a.trim().slice(0, 50))
      .filter(Boolean)
      .slice(0, 16);
  }
  if (typeof prefs.musicOnboardingDone === 'boolean') {
    payload.musicOnboardingDone = prefs.musicOnboardingDone;
  }

  try {
    if (isNewDoc === false) {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      return;
    }
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const updateFields: Record<string, unknown> = {
        autoSkipEnabled: payload.autoSkipEnabled,
        privacyEmbed: payload.privacyEmbed,
        skipCategories: payload.skipCategories,
        playbackRate: payload.playbackRate,
        totalSecondsSkipped: payload.totalSecondsSkipped,
        totalSegmentsSkipped: payload.totalSegmentsSkipped,
        updatedAt: serverTimestamp(),
      };
      if ('favoriteGenres' in payload) updateFields.favoriteGenres = payload.favoriteGenres;
      if ('favoriteArtists' in payload) updateFields.favoriteArtists = payload.favoriteArtists;
      if ('musicOnboardingDone' in payload) {
        updateFields.musicOnboardingDone = payload.musicOnboardingDone;
      }
      await updateDoc(ref, updateFields);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchWatchHistory(uid: string): Promise<WatchHistoryItem[]> {
  const path = 'watchHistory';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('watchedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const videoId = String(data.videoId || '');
        if (!isValidVideoId(videoId)) return null;
        return {
          id: d.id,
          videoId,
          title: String(data.title || ''),
          channelName: String(data.channelName || 'Canal do YouTube'),
          thumbnail: sanitizeThumbnailUrl(videoId, String(data.thumbnail || '')),
          duration: String(data.duration || ''),
          durationSeconds: sanitizeNumber(data.durationSeconds, 0, LIMITS.maxSeconds, 0),
          folder: String(data.folder || 'Assistidos'),
          note: String(data.note || ''),
          favorite: Boolean(data.favorite),
          watchCount: sanitizeNumber(data.watchCount, 1, 100000, 1),
          skippedSeconds: sanitizeNumber(data.skippedSeconds, 0, LIMITS.maxSeconds, 0),
          skippedCount: sanitizeNumber(data.skippedCount, 0, 100000, 0),
          watchedAtMs: toMillis(data.watchedAt),
        };
      })
      .filter((item): item is WatchHistoryItem => item !== null);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertWatchHistoryEntry(
  uid: string,
  video: VideoItem,
  existing?: WatchHistoryItem
): Promise<WatchHistoryItem> {
  const id = makeSafeWatchId(uid, video.videoId);
  const path = `watchHistory/${id}`;
  const ref = doc(db, 'watchHistory', id);

  const safeTitle = clampString(video.title, LIMITS.titleMaxLength, `Vídeo ${video.videoId}`);
  const safeChannel = clampString(video.channelName, LIMITS.channelMaxLength, 'Canal do YouTube');
  const safeThumb = sanitizeThumbnailUrl(video.videoId, video.thumbnail);
  const safeDuration = clampString(video.duration, LIMITS.durationMaxLength, '');
  const safeDurSec = sanitizeNumber(video.durationSeconds, 0, LIMITS.maxSeconds, 0);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const nextCount = sanitizeNumber(data.watchCount, 1, 99999, 1) + 1;
      await updateDoc(ref, {
        title: safeTitle,
        channelName: safeChannel,
        thumbnail: safeThumb,
        duration: safeDuration || String(data.duration || ''),
        durationSeconds: safeDurSec || sanitizeNumber(data.durationSeconds, 0, LIMITS.maxSeconds, 0),
        watchCount: nextCount,
        watchedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        id,
        videoId: video.videoId,
        title: safeTitle,
        channelName: safeChannel,
        thumbnail: safeThumb,
        duration: safeDuration || String(data.duration || ''),
        durationSeconds: safeDurSec || sanitizeNumber(data.durationSeconds, 0, LIMITS.maxSeconds, 0),
        folder: String(data.folder || existing?.folder || 'Assistidos'),
        note: String(data.note || existing?.note || ''),
        favorite: Boolean(data.favorite),
        watchCount: nextCount,
        skippedSeconds: sanitizeNumber(data.skippedSeconds, 0, LIMITS.maxSeconds, 0),
        skippedCount: sanitizeNumber(data.skippedCount, 0, 100000, 0),
        watchedAtMs: Date.now(),
      };
    }

    const folder = clampString(existing?.folder || 'Assistidos', LIMITS.folderMaxLength, 'Assistidos');
    const note = clampString(existing?.note || '', LIMITS.noteMaxLength, '');
    await setDoc(ref, {
      ownerId: uid,
      videoId: video.videoId,
      title: safeTitle,
      channelName: safeChannel,
      thumbnail: safeThumb,
      duration: safeDuration,
      durationSeconds: safeDurSec,
      folder,
      note,
      favorite: false,
      watchCount: 1,
      skippedSeconds: 0,
      skippedCount: 0,
      watchedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      id,
      videoId: video.videoId,
      title: safeTitle,
      channelName: safeChannel,
      thumbnail: safeThumb,
      duration: safeDuration,
      durationSeconds: safeDurSec,
      folder,
      note,
      favorite: false,
      watchCount: 1,
      skippedSeconds: 0,
      skippedCount: 0,
      watchedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateWatchHistoryEntry(
  id: string,
  patch: Partial<Pick<WatchHistoryItem, 'folder' | 'note' | 'favorite' | 'skippedSeconds' | 'skippedCount'>>
): Promise<void> {
  const path = `watchHistory/${id}`;
  const ref = doc(db, 'watchHistory', id);
  const updateData: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (typeof patch.folder === 'string') {
    updateData.folder = clampString(patch.folder, LIMITS.folderMaxLength, 'Assistidos');
  }
  if (typeof patch.note === 'string') {
    updateData.note = clampString(patch.note, LIMITS.noteMaxLength, '');
  }
  if (typeof patch.favorite === 'boolean') {
    updateData.favorite = patch.favorite;
  }
  if (typeof patch.skippedSeconds === 'number') {
    updateData.skippedSeconds = sanitizeNumber(patch.skippedSeconds, 0, LIMITS.maxSeconds, 0);
  }
  if (typeof patch.skippedCount === 'number') {
    updateData.skippedCount = sanitizeNumber(patch.skippedCount, 0, 100000, 0);
  }

  try {
    await updateDoc(ref, updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWatchHistoryEntry(id: string): Promise<void> {
  const path = `watchHistory/${id}`;
  try {
    await deleteDoc(doc(db, 'watchHistory', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllWatchHistory(uid: string): Promise<void> {
  const path = 'watchHistory';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(200));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchSearchHistory(uid: string): Promise<SearchHistoryItem[]> {
  const path = 'searchHistory';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('searchedAt', 'desc'),
      limit(80)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          query: String(data.query || ''),
          resultCount: sanitizeNumber(data.resultCount, 0, 1000, 0),
          pinned: Boolean(data.pinned),
          searchedAtMs: toMillis(data.searchedAt),
        };
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.searchedAtMs - a.searchedAtMs;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertSearchHistoryEntry(
  uid: string,
  searchQuery: string,
  resultCount: number
): Promise<SearchHistoryItem> {
  const cleanQuery = clampString(searchQuery, LIMITS.queryMaxLength, '');
  const id = makeSafeSearchId(uid, cleanQuery);
  const path = `searchHistory/${id}`;
  const ref = doc(db, 'searchHistory', id);
  const safeCount = sanitizeNumber(resultCount, 0, 1000, 0);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      await updateDoc(ref, {
        query: cleanQuery,
        resultCount: safeCount,
        searchedAt: serverTimestamp(),
      });
      return {
        id,
        query: cleanQuery,
        resultCount: safeCount,
        pinned: Boolean(data.pinned),
        searchedAtMs: Date.now(),
      };
    }

    await setDoc(ref, {
      ownerId: uid,
      query: cleanQuery,
      resultCount: safeCount,
      pinned: false,
      searchedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
    return {
      id,
      query: cleanQuery,
      resultCount: safeCount,
      pinned: false,
      searchedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function togglePinSearchHistory(id: string, pinned: boolean): Promise<void> {
  const path = `searchHistory/${id}`;
  try {
    await updateDoc(doc(db, 'searchHistory', id), { pinned });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSearchHistoryEntry(id: string): Promise<void> {
  const path = `searchHistory/${id}`;
  try {
    await deleteDoc(doc(db, 'searchHistory', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllSearchHistory(uid: string): Promise<void> {
  const path = 'searchHistory';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(200));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchCustomSkipsForVideo(
  uid: string,
  videoId: string
): Promise<SkipSegment[]> {
  const path = 'customSkips';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      where('videoId', '==', videoId),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const category = String(data.category || 'sponsor') as SkipCategory;
        return {
          id: d.id,
          startTime: sanitizeNumber(data.startTime, 0, LIMITS.maxSeconds, 0),
          endTime: sanitizeNumber(data.endTime, 0, LIMITS.maxSeconds, 0),
          category,
          label: String(data.label || SKIP_CATEGORY_META[category]?.label || 'Trecho'),
          source: 'custom' as const,
        };
      })
      .sort((a, b) => a.startTime - b.startTime);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCustomSkip(
  uid: string,
  videoId: string,
  startTime: number,
  endTime: number,
  category: SkipCategory,
  label: string
): Promise<SkipSegment> {
  const safeStart = sanitizeNumber(startTime, 0, LIMITS.maxSeconds, 0);
  const safeEnd = sanitizeNumber(endTime, safeStart + 1, LIMITS.maxSeconds, safeStart + 1);
  const id = makeSafeCustomSkipId(uid, videoId, safeStart, safeEnd);
  const path = `customSkips/${id}`;
  const safeLabel = clampString(
    label || SKIP_CATEGORY_META[category].label,
    LIMITS.labelMaxLength,
    SKIP_CATEGORY_META[category].label
  );

  try {
    await setDoc(doc(db, 'customSkips', id), {
      ownerId: uid,
      videoId,
      startTime: safeStart,
      endTime: safeEnd,
      category,
      label: safeLabel,
      createdAt: serverTimestamp(),
    });
    return {
      id,
      startTime: safeStart,
      endTime: safeEnd,
      category,
      label: safeLabel,
      source: 'custom',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCustomSkip(id: string): Promise<void> {
  const path = `customSkips/${id}`;
  try {
    await deleteDoc(doc(db, 'customSkips', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* -------------------------------------------------------------------------- */
/* Custom Playlists (Firestore /playlists + /playlists/{id}/items)            */
/* -------------------------------------------------------------------------- */

function sanitizeCoverThumbnail(candidate?: string): string {
  const clean = (candidate || '').trim();
  if (clean && LIMITS.thumbnailPattern.test(clean) && clean.length <= LIMITS.thumbnailMaxLength) {
    try {
      const parsed = new URL(clean);
      if (parsed.protocol === 'https:' && isAllowedImageHost(parsed.hostname)) {
        return parsed.toString().slice(0, LIMITS.thumbnailMaxLength);
      }
    } catch {
      // Invalid URL
    }
  }
  return '';
}

export async function fetchPlaylists(uid: string): Promise<Playlist[]> {
  const path = 'playlists';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const rawCustom = typeof data.customCover === 'string' ? data.customCover : '';
      return {
        id: d.id,
        name: clampString(String(data.name || 'Playlist'), LIMITS.playlistNameMaxLength, 'Playlist'),
        description: clampString(String(data.description || ''), LIMITS.playlistDescMaxLength, ''),
        coverThumbnail: sanitizeCoverThumbnail(String(data.coverThumbnail || '')),
        customCover: isValidCustomCover(rawCustom) ? rawCustom : '',
        itemCount: sanitizeNumber(data.itemCount, 0, 500, 0),
        createdAtMs: toMillis(data.createdAt),
        updatedAtMs: toMillis(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPlaylistItems(
  uid: string,
  playlistId: string
): Promise<PlaylistItem[]> {
  const path = `playlists/${playlistId}/items`;
  try {
    const q = query(
      collection(db, 'playlists', playlistId, 'items'),
      where('ownerId', '==', uid),
      orderBy('position', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const videoId = String(data.videoId || d.id);
        if (!isValidVideoId(videoId)) return null;
        return {
          id: d.id,
          videoId,
          title: clampString(String(data.title || `Vídeo ${videoId}`), LIMITS.titleMaxLength, `Vídeo ${videoId}`),
          channelName: clampString(String(data.channelName || 'Canal do YouTube'), LIMITS.channelMaxLength, 'Canal do YouTube'),
          thumbnail: sanitizeThumbnailUrl(videoId, String(data.thumbnail || '')),
          duration: clampString(String(data.duration || ''), LIMITS.durationMaxLength, ''),
          durationSeconds: sanitizeNumber(data.durationSeconds, 0, LIMITS.maxSeconds, 0),
          position: sanitizeNumber(data.position, 0, 1000000, 0),
          addedAtMs: toMillis(data.addedAt),
        };
      })
      .filter((item): item is PlaylistItem => item !== null);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createPlaylistDoc(
  uid: string,
  name: string,
  description: string,
  customCover = ''
): Promise<Playlist> {
  const id = makeSafePlaylistId(uid);
  const path = `playlists/${id}`;
  const safeName = clampString(name, LIMITS.playlistNameMaxLength, 'Nova playlist');
  const safeDesc = clampString(description, LIMITS.playlistDescMaxLength, '');
  const safeCustomCover = isValidCustomCover(customCover) ? customCover.trim() : '';
  const now = Date.now();
  try {
    await setDoc(doc(db, 'playlists', id), {
      ownerId: uid,
      name: safeName,
      description: safeDesc,
      coverThumbnail: '',
      customCover: safeCustomCover,
      itemCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      name: safeName,
      description: safeDesc,
      coverThumbnail: '',
      customCover: safeCustomCover,
      itemCount: 0,
      createdAtMs: now,
      updatedAtMs: now,
      items: [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePlaylistMetadataDoc(
  playlistId: string,
  name: string,
  description: string,
  customCover?: string
): Promise<void> {
  const path = `playlists/${playlistId}`;
  const safeName = clampString(name, LIMITS.playlistNameMaxLength, 'Playlist');
  const safeDesc = clampString(description, LIMITS.playlistDescMaxLength, '');
  const updateData: Record<string, unknown> = {
    name: safeName,
    description: safeDesc,
    updatedAt: serverTimestamp(),
  };
  if (typeof customCover === 'string') {
    updateData.customCover = isValidCustomCover(customCover) ? customCover.trim() : '';
  }
  try {
    await updateDoc(doc(db, 'playlists', playlistId), updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePlaylistDoc(uid: string, playlistId: string): Promise<void> {
  const path = `playlists/${playlistId}`;
  try {
    const q = query(
      collection(db, 'playlists', playlistId, 'items'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'playlists', playlistId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addVideoToPlaylistDoc(
  uid: string,
  playlist: Playlist,
  video: VideoItem,
  currentItems: PlaylistItem[]
): Promise<{ item: PlaylistItem; nextCover: string; nextCount: number }> {
  const itemId = video.videoId;
  const path = `playlists/${playlist.id}/items/${itemId}`;
  const safeTitle = clampString(video.title, LIMITS.titleMaxLength, `Vídeo ${video.videoId}`);
  const safeChannel = clampString(video.channelName, LIMITS.channelMaxLength, 'Canal do YouTube');
  const safeThumb = sanitizeThumbnailUrl(video.videoId, video.thumbnail);
  const safeDuration = clampString(video.duration, LIMITS.durationMaxLength, '');
  const safeDurSec = sanitizeNumber(video.durationSeconds, 0, LIMITS.maxSeconds, 0);
  const existsAlready = currentItems.some((i) => i.videoId === video.videoId);
  const maxPos = currentItems.reduce((acc, i) => Math.max(acc, i.position), -1);
  const position = existsAlready
    ? currentItems.find((i) => i.videoId === video.videoId)!.position
    : Math.min(1000000, maxPos + 1);
  const nextCount = existsAlready ? currentItems.length : Math.min(500, currentItems.length + 1);
  const nextCover = playlist.coverThumbnail || safeThumb;

  try {
    const batch = writeBatch(db);
    if (!existsAlready) {
      batch.set(doc(db, 'playlists', playlist.id, 'items', itemId), {
        ownerId: uid,
        videoId: video.videoId,
        title: safeTitle,
        channelName: safeChannel,
        thumbnail: safeThumb,
        duration: safeDuration,
        durationSeconds: safeDurSec,
        position,
        addedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'playlists', playlist.id), {
        coverThumbnail: nextCover,
        itemCount: nextCount,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
    return {
      item: {
        id: itemId,
        videoId: video.videoId,
        title: safeTitle,
        channelName: safeChannel,
        thumbnail: safeThumb,
        duration: safeDuration,
        durationSeconds: safeDurSec,
        position,
        addedAtMs: Date.now(),
      },
      nextCover,
      nextCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeVideoFromPlaylistDoc(
  playlistId: string,
  videoId: string,
  remainingItems: PlaylistItem[]
): Promise<{ nextCover: string; nextCount: number }> {
  const path = `playlists/${playlistId}/items/${videoId}`;
  const sorted = [...remainingItems].sort((a, b) => a.position - b.position);
  const nextCover = sorted[0]?.thumbnail ? sanitizeCoverThumbnail(sorted[0].thumbnail) : '';
  const nextCount = Math.min(500, sorted.length);
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'playlists', playlistId, 'items', videoId));
    batch.update(doc(db, 'playlists', playlistId), {
      coverThumbnail: nextCover,
      itemCount: nextCount,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { nextCover, nextCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function swapPlaylistItemPositionsDoc(
  playlistId: string,
  itemA: PlaylistItem,
  itemB: PlaylistItem
): Promise<void> {
  const path = `playlists/${playlistId}/items`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'playlists', playlistId, 'items', itemA.id), {
      position: itemB.position,
    });
    batch.update(doc(db, 'playlists', playlistId, 'items', itemB.id), {
      position: itemA.position,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
