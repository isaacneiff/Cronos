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
  MovieHistoryItem,
  MovieItem,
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
  LIMITS,
  makeSafeCustomSkipId,
  makeSafeMovieId,
  makeSafeSearchId,
  makeSafeWatchId,
  sanitizeNumber,
  sanitizeSkipCategories,
  sanitizeThumbnailUrl,
} from './validation';

const LOCAL_KEYS = {
  prefs: 'corto_prefs_v1',
  watch: 'corto_watch_history_v1',
  movies: 'corto_movie_history_v1',
  search: 'corto_search_history_v1',
  customSkips: 'corto_custom_skips_v1',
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
  return readLocal<WatchHistoryItem[]>(LOCAL_KEYS.watch, []).sort(
    (a, b) => b.watchedAtMs - a.watchedAtMs
  );
}

export function saveLocalWatchHistory(items: WatchHistoryItem[]): void {
  writeLocal(LOCAL_KEYS.watch, items.slice(0, 150));
}

export function loadLocalMovieHistory(): MovieHistoryItem[] {
  return readLocal<MovieHistoryItem[]>(LOCAL_KEYS.movies, []).sort(
    (a, b) => b.watchedAtMs - a.watchedAtMs
  );
}

export function saveLocalMovieHistory(items: MovieHistoryItem[]): void {
  writeLocal(LOCAL_KEYS.movies, items.slice(0, 150));
}

export function loadLocalSearchHistory(): SearchHistoryItem[] {
  return readLocal<SearchHistoryItem[]>(LOCAL_KEYS.search, []).sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.searchedAtMs - a.searchedAtMs;
  });
}

export function saveLocalSearchHistory(items: SearchHistoryItem[]): void {
  writeLocal(LOCAL_KEYS.search, items.slice(0, 100));
}

export function loadLocalCustomSkips(videoId: string): SkipSegment[] {
  const all = readLocal<Record<string, SkipSegment[]>>(LOCAL_KEYS.customSkips, {});
  return all[videoId] || [];
}

export function saveLocalCustomSkips(videoId: string, segments: SkipSegment[]): void {
  const all = readLocal<Record<string, SkipSegment[]>>(LOCAL_KEYS.customSkips, {});
  all[videoId] = segments.slice(0, 50);
  writeLocal(LOCAL_KEYS.customSkips, all);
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
  const payload = {
    ownerId: uid,
    autoSkipEnabled: Boolean(prefs.autoSkipEnabled),
    privacyEmbed: Boolean(prefs.privacyEmbed),
    skipCategories: sanitizeSkipCategories(prefs.skipCategories),
    playbackRate: sanitizeNumber(prefs.playbackRate, 0.25, 2, 1),
    totalSecondsSkipped: sanitizeNumber(prefs.totalSecondsSkipped, 0, 99999999, 0),
    totalSegmentsSkipped: sanitizeNumber(prefs.totalSegmentsSkipped, 0, 99999999, 0),
  };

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
      await updateDoc(ref, {
        autoSkipEnabled: payload.autoSkipEnabled,
        privacyEmbed: payload.privacyEmbed,
        skipCategories: payload.skipCategories,
        playbackRate: payload.playbackRate,
        totalSecondsSkipped: payload.totalSecondsSkipped,
        totalSegmentsSkipped: payload.totalSegmentsSkipped,
        updatedAt: serverTimestamp(),
      });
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
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        videoId: String(data.videoId || ''),
        title: String(data.title || ''),
        channelName: String(data.channelName || 'Canal do YouTube'),
        thumbnail: sanitizeThumbnailUrl(String(data.videoId || ''), String(data.thumbnail || '')),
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
    });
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
/* Movie History (Public-domain Catalog) Firestore Helpers                    */
/* -------------------------------------------------------------------------- */

export async function fetchMovieHistory(uid: string): Promise<MovieHistoryItem[]> {
  const path = 'movieHistory';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('watchedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const movieId = String(data.movieId || '');
      const rawThumb = String(data.thumbnail || '');
      return {
        id: d.id,
        movieId,
        source: 'archive',
        title: String(data.title || ''),
        creator: String(data.creator || 'Domínio Público'),
        year: String(data.year || ''),
        thumbnail: rawThumb.startsWith('https://')
          ? rawThumb.slice(0, 300)
          : `https://archive.org/services/img/${encodeURIComponent(movieId)}`,
        duration: String(data.duration || ''),
        durationSeconds: sanitizeNumber(data.durationSeconds, 0, LIMITS.maxSeconds, 0),
        progressSeconds: sanitizeNumber(data.progressSeconds, 0, LIMITS.maxSeconds, 0),
        folder: String(data.folder || 'Filmes'),
        note: String(data.note || ''),
        favorite: Boolean(data.favorite),
        watchCount: sanitizeNumber(data.watchCount, 1, 100000, 1),
        watchedAtMs: toMillis(data.watchedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertMovieHistoryEntry(
  uid: string,
  movie: MovieItem,
  existing?: MovieHistoryItem
): Promise<MovieHistoryItem> {
  const id = makeSafeMovieId(uid, movie.id);
  const path = `movieHistory/${id}`;
  const ref = doc(db, 'movieHistory', id);

  const safeTitle = clampString(movie.title, LIMITS.titleMaxLength, movie.id);
  const safeCreator = clampString(movie.creator, LIMITS.channelMaxLength, 'Domínio Público');
  const safeYear = clampString(movie.year, 12, '');
  const safeThumb = movie.thumbnail.startsWith('https://')
    ? movie.thumbnail.slice(0, 300)
    : `https://archive.org/services/img/${encodeURIComponent(movie.id)}`;
  const safeDuration = clampString(movie.duration, LIMITS.durationMaxLength, '');
  const safeDurSec = sanitizeNumber(movie.durationSeconds, 0, LIMITS.maxSeconds, 0);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const nextCount = sanitizeNumber(data.watchCount, 1, 99999, 1) + 1;
      await updateDoc(ref, {
        title: safeTitle,
        creator: safeCreator,
        year: safeYear || String(data.year || ''),
        thumbnail: safeThumb,
        duration: safeDuration || String(data.duration || ''),
        durationSeconds: safeDurSec || sanitizeNumber(data.durationSeconds, 0, LIMITS.maxSeconds, 0),
        watchCount: nextCount,
        watchedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        id,
        movieId: movie.id,
        source: 'archive',
        title: safeTitle,
        creator: safeCreator,
        year: safeYear || String(data.year || ''),
        thumbnail: safeThumb,
        duration: safeDuration || String(data.duration || ''),
        durationSeconds: safeDurSec || sanitizeNumber(data.durationSeconds, 0, LIMITS.maxSeconds, 0),
        progressSeconds: sanitizeNumber(data.progressSeconds, 0, LIMITS.maxSeconds, 0),
        folder: String(data.folder || existing?.folder || 'Filmes'),
        note: String(data.note || existing?.note || ''),
        favorite: Boolean(data.favorite),
        watchCount: nextCount,
        watchedAtMs: Date.now(),
      };
    }

    const folder = clampString(existing?.folder || 'Filmes', LIMITS.folderMaxLength, 'Filmes');
    const note = clampString(existing?.note || '', LIMITS.noteMaxLength, '');
    await setDoc(ref, {
      ownerId: uid,
      movieId: movie.id,
      source: 'archive',
      title: safeTitle,
      creator: safeCreator,
      year: safeYear,
      thumbnail: safeThumb,
      duration: safeDuration,
      durationSeconds: safeDurSec,
      progressSeconds: 0,
      folder,
      note,
      favorite: false,
      watchCount: 1,
      watchedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      id,
      movieId: movie.id,
      source: 'archive',
      title: safeTitle,
      creator: safeCreator,
      year: safeYear,
      thumbnail: safeThumb,
      duration: safeDuration,
      durationSeconds: safeDurSec,
      progressSeconds: 0,
      folder,
      note,
      favorite: false,
      watchCount: 1,
      watchedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateMovieHistoryEntry(
  id: string,
  patch: Partial<Pick<MovieHistoryItem, 'folder' | 'note' | 'favorite' | 'progressSeconds'>>
): Promise<void> {
  const path = `movieHistory/${id}`;
  const ref = doc(db, 'movieHistory', id);
  const updateData: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof patch.folder === 'string') {
    updateData.folder = clampString(patch.folder, LIMITS.folderMaxLength, 'Filmes');
  }
  if (typeof patch.note === 'string') {
    updateData.note = clampString(patch.note, LIMITS.noteMaxLength, '');
  }
  if (typeof patch.favorite === 'boolean') {
    updateData.favorite = patch.favorite;
  }
  if (typeof patch.progressSeconds === 'number') {
    updateData.progressSeconds = sanitizeNumber(patch.progressSeconds, 0, LIMITS.maxSeconds, 0);
  }

  try {
    await updateDoc(ref, updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMovieHistoryEntry(id: string): Promise<void> {
  const path = `movieHistory/${id}`;
  try {
    await deleteDoc(doc(db, 'movieHistory', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllMovieHistory(uid: string): Promise<void> {
  const path = 'movieHistory';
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
