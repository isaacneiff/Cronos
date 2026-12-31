import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Compass,
  Film,
  History,
  LogOut,
  Menu,
  Play,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  AppView,
  MovieDetail,
  MovieHistoryItem,
  MovieItem,
  SearchHistoryItem,
  SkipCategory,
  SkipSegment,
  UserPreferences,
  VideoItem,
  WatchHistoryItem,
} from './types';
import { DEFAULT_PREFERENCES, SKIP_CATEGORY_META } from './types';
import {
  auth,
  isQuotaError,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  clearAllMovieHistory,
  clearAllSearchHistory,
  clearAllWatchHistory,
  createCustomSkip,
  deleteCustomSkip,
  deleteMovieHistoryEntry,
  deleteSearchHistoryEntry,
  deleteWatchHistoryEntry,
  fetchCustomSkipsForVideo,
  fetchMovieHistory,
  fetchSearchHistory,
  fetchUserPreferences,
  fetchWatchHistory,
  loadLocalCustomSkips,
  loadLocalMovieHistory,
  loadLocalPreferences,
  loadLocalSearchHistory,
  loadLocalWatchHistory,
  persistUserPreferences,
  saveLocalCustomSkips,
  saveLocalMovieHistory,
  saveLocalPreferences,
  saveLocalSearchHistory,
  saveLocalWatchHistory,
  togglePinSearchHistory,
  updateMovieHistoryEntry,
  updateWatchHistoryEntry,
  upsertMovieHistoryEntry,
  upsertSearchHistoryEntry,
  upsertWatchHistoryEntry,
} from './lib/storage';
import {
  extractYouTubeVideoId,
  formatSavedDuration,
  makeSafeMovieId,
  makeSafeSearchId,
  makeSafeWatchId,
} from './lib/validation';
import { VideoCard } from './components/VideoCard';
import { YouTubePlayer } from './components/YouTubePlayer';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';
import { MoviesView } from './components/MoviesView';
import { MoviePlayer } from './components/MoviePlayer';
import { RedeCanaisView } from './components/RedeCanaisView';

const TOPIC_SHORTCUTS = [
  'Documentários',
  'Tecnologia',
  'Ciência',
  'Música Lo-Fi',
  'Podcasts',
  'Design',
  'História',
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [view, setView] = useState<AppView>('explore');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [searchResults, setSearchResults] = useState<VideoItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [currentVideo, setCurrentVideo] = useState<VideoItem | null>(null);
  const [sponsorSegments, setSponsorSegments] = useState<SkipSegment[]>([]);
  const [customSegments, setCustomSegments] = useState<SkipSegment[]>([]);
  const [loadingSegments, setLoadingSegments] = useState(false);

  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [movieHistory, setMovieHistory] = useState<MovieHistoryItem[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);

  // Public-domain movie catalog state (Internet Archive provider)
  const [movies, setMovies] = useState<MovieItem[]>([]);
  const [movieQuery, setMovieQuery] = useState('');
  const [isLoadingMovies, setIsLoadingMovies] = useState(false);
  const [movieError, setMovieError] = useState('');
  const [currentMovie, setCurrentMovie] = useState<MovieDetail | null>(null);
  const [loadingMovieDetail, setLoadingMovieDetail] = useState(false);
  const moviesBootedRef = useRef(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const initialLoadRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  // Test Firestore connection once on mount
  useEffect(() => {
    testConnection();
  }, []);

  // Auth Readiness Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load Preferences + History from Firestore (if signed in) or localStorage (guest)
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;

    async function hydrate() {
      if (user) {
        try {
          const [prefs, watches, moviesList, searches] = await Promise.all([
            fetchUserPreferences(user.uid),
            fetchWatchHistory(user.uid),
            fetchMovieHistory(user.uid),
            fetchSearchHistory(user.uid),
          ]);
          if (cancelled) return;
          setPreferences(prefs);
          setWatchHistory(watches);
          setMovieHistory(moviesList);
          setSearchHistory(searches);
        } catch (err) {
          if (cancelled) return;
          if (isQuotaError(err)) {
            showToast('Limite diário do banco de dados atingido. Usando armazenamento local.');
          } else {
            showToast('Não foi possível sincronizar o histórico agora.');
          }
          setPreferences(loadLocalPreferences());
          setWatchHistory(loadLocalWatchHistory());
          setMovieHistory(loadLocalMovieHistory());
          setSearchHistory(loadLocalSearchHistory());
        }
      } else {
        setPreferences(loadLocalPreferences());
        setWatchHistory(loadLocalWatchHistory());
        setMovieHistory(loadLocalMovieHistory());
        setSearchHistory(loadLocalSearchHistory());
      }
    }

    hydrate();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, showToast]);

  // Keyboard shortcut `/` to focus search bar
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const recordSearch = useCallback(
    async (queryText: string, resultCount: number) => {
      const clean = queryText.trim();
      if (!clean) return;

      if (user) {
        try {
          const saved = await upsertSearchHistoryEntry(user.uid, clean, resultCount);
          setSearchHistory((prev) => {
            const filtered = prev.filter((item) => item.id !== saved.id);
            return [saved, ...filtered].sort((a, b) => {
              if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
              return b.searchedAtMs - a.searchedAtMs;
            });
          });
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário de gravações atingido.');
        }
      } else {
        const id = makeSafeSearchId('local', clean);
        setSearchHistory((prev) => {
          const existing = prev.find((i) => i.id === id);
          const entry: SearchHistoryItem = {
            id,
            query: clean,
            resultCount,
            pinned: existing?.pinned || false,
            searchedAtMs: Date.now(),
          };
          const next = [entry, ...prev.filter((i) => i.id !== id)].sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return b.searchedAtMs - a.searchedAtMs;
          });
          saveLocalSearchHistory(next);
          return next;
        });
      }
    },
    [user, showToast]
  );

  const openVideo = useCallback(
    async (video: VideoItem) => {
      setCurrentVideo(video);
      setView('watch');
      setMobileMenuOpen(false);
      setSponsorSegments([]);
      setCustomSegments([]);
      setLoadingSegments(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // Load SponsorBlock + custom skip segments in parallel
      const sbPromise = fetch(`/api/sponsorblock?videoId=${encodeURIComponent(video.videoId)}`)
        .then((r) => (r.ok ? r.json() : { segments: [] }))
        .then((d: { segments?: SkipSegment[] }) => (Array.isArray(d.segments) ? d.segments : []))
        .catch(() => [] as SkipSegment[]);

      const customPromise = user
        ? fetchCustomSkipsForVideo(user.uid, video.videoId).catch(() => [] as SkipSegment[])
        : Promise.resolve(loadLocalCustomSkips(video.videoId));

      const [sb, custom] = await Promise.all([sbPromise, customPromise]);
      setSponsorSegments(sb);
      setCustomSegments(custom);
      setLoadingSegments(false);

      // Persist watch history entry
      if (user) {
        try {
          const existing = watchHistory.find((w) => w.videoId === video.videoId);
          const saved = await upsertWatchHistoryEntry(user.uid, video, existing);
          setWatchHistory((prev) => [saved, ...prev.filter((w) => w.videoId !== video.videoId)]);
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      } else {
        setWatchHistory((prev) => {
          const existing = prev.find((w) => w.videoId === video.videoId);
          const entry: WatchHistoryItem = existing
            ? {
                ...existing,
                title: video.title,
                channelName: video.channelName,
                thumbnail: video.thumbnail,
                duration: video.duration || existing.duration,
                durationSeconds: video.durationSeconds || existing.durationSeconds,
                watchCount: existing.watchCount + 1,
                watchedAtMs: Date.now(),
              }
            : {
                id: makeSafeWatchId('local', video.videoId),
                videoId: video.videoId,
                title: video.title,
                channelName: video.channelName,
                thumbnail: video.thumbnail,
                duration: video.duration,
                durationSeconds: video.durationSeconds,
                folder: 'Assistidos',
                note: '',
                favorite: false,
                watchCount: 1,
                skippedSeconds: 0,
                skippedCount: 0,
                watchedAtMs: Date.now(),
              };
          const next = [entry, ...prev.filter((w) => w.videoId !== video.videoId)];
          saveLocalWatchHistory(next);
          return next;
        });
      }
    },
    [user, watchHistory, showToast]
  );

  const performSearch = useCallback(
    async (rawQuery: string, saveToHistory = true) => {
      const clean = rawQuery.trim();
      if (!clean) return;

      // Support pasting direct YouTube URL or 11-char ID
      const directId = extractYouTubeVideoId(clean);
      if (directId) {
        setIsSearching(true);
        setSearchError('');
        try {
          const res = await fetch(`/api/youtube/video?id=${encodeURIComponent(directId)}`);
          const data = (await res.json()) as { video?: VideoItem };
          const video: VideoItem = data.video || {
            videoId: directId,
            title: `Vídeo ${directId}`,
            channelName: 'Canal do YouTube',
            thumbnail: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`,
            duration: '',
            durationSeconds: 0,
            views: '',
            publishedTime: '',
          };
          setIsSearching(false);
          await openVideo(video);
          return;
        } catch {
          setIsSearching(false);
          await openVideo({
            videoId: directId,
            title: `Vídeo ${directId}`,
            channelName: 'Canal do YouTube',
            thumbnail: `https://i.ytimg.com/vi/${directId}/hqdefault.jpg`,
            duration: '',
            durationSeconds: 0,
            views: '',
            publishedTime: '',
          });
          return;
        }
      }

      setView('explore');
      setMobileMenuOpen(false);
      setActiveQuery(clean);
      setSearchInput(clean);
      setIsSearching(true);
      setSearchError('');

      try {
        const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(clean)}`);
        const data = (await res.json()) as { videos?: VideoItem[]; error?: string };
        if (!res.ok || !Array.isArray(data.videos)) {
          throw new Error(data.error || 'Erro ao pesquisar no YouTube.');
        }
        setSearchResults(data.videos);
        if (saveToHistory) {
          await recordSearch(clean, data.videos.length);
        }
      } catch (err) {
        setSearchError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar resultados agora. Cole um link do YouTube na busca.'
        );
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    },
    [openVideo, recordSearch]
  );

  // Handle incoming Web Share Target / App Shortcuts / ?v= deep links on boot
  useEffect(() => {
    if (initialLoadRef.current) return;
    initialLoadRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const sharedUrl = params.get('share_url') || '';
    const sharedText = params.get('share_text') || '';
    const directV = params.get('v') || '';
    const targetView = params.get('view');

    const candidateFromShare =
      extractYouTubeVideoId(directV) ||
      extractYouTubeVideoId(sharedUrl) ||
      extractYouTubeVideoId(sharedText) ||
      (() => {
        const urlMatch = `${sharedUrl} ${sharedText}`.match(/https?:\/\/[^\s]+/i);
        return urlMatch ? extractYouTubeVideoId(urlMatch[0]) : null;
      })();

    if (params.toString()) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    if (candidateFromShare) {
      performSearch(candidateFromShare, false);
      return;
    }

    if (targetView === 'history' || targetView === 'settings' || targetView === 'explore') {
      setView(targetView);
    }

    performSearch('Documentários em português', false);
  }, [performSearch]);

  const searchMovies = useCallback(async (queryText: string) => {
    const clean = queryText.trim();
    setMovieQuery(clean);
    setIsLoadingMovies(true);
    setMovieError('');
    try {
      const res = await fetch(`/api/movies/search?q=${encodeURIComponent(clean)}`);
      const data = (await res.json()) as { movies?: MovieItem[]; error?: string };
      if (!res.ok || !Array.isArray(data.movies)) {
        throw new Error(data.error || 'Erro ao buscar filmes.');
      }
      setMovies(data.movies);
    } catch (err) {
      setMovieError(
        err instanceof Error ? err.message : 'Não foi possível carregar os filmes agora.'
      );
      setMovies([]);
    } finally {
      setIsLoadingMovies(false);
    }
  }, []);

  useEffect(() => {
    if (view === 'movies' && !moviesBootedRef.current) {
      moviesBootedRef.current = true;
      searchMovies('');
    }
  }, [view, searchMovies]);

  const openMovie = useCallback(
    async (movie: MovieItem) => {
      const fallbackDetail: MovieDetail = {
        ...movie,
        streamUrl: null,
        embedUrl: `https://archive.org/embed/${encodeURIComponent(movie.id)}`,
        streamFormat: 'embed',
        genres: [],
        language: '',
      };
      setCurrentMovie(fallbackDetail);
      setView('watch-movie');
      setLoadingMovieDetail(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });

      try {
        const res = await fetch(`/api/movies/detail?id=${encodeURIComponent(movie.id)}`);
        const data = (await res.json()) as { movie?: MovieDetail };
        if (res.ok && data.movie) {
          setCurrentMovie(data.movie);
        }
      } catch {
        // Keep embed fallback
      } finally {
        setLoadingMovieDetail(false);
      }

      if (user) {
        try {
          const existing = movieHistory.find((m) => m.movieId === movie.id);
          const saved = await upsertMovieHistoryEntry(user.uid, movie, existing);
          setMovieHistory((prev) => [saved, ...prev.filter((m) => m.movieId !== movie.id)]);
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      } else {
        setMovieHistory((prev) => {
          const existing = prev.find((m) => m.movieId === movie.id);
          const entry: MovieHistoryItem = existing
            ? {
                ...existing,
                title: movie.title,
                creator: movie.creator,
                year: movie.year || existing.year,
                thumbnail: movie.thumbnail,
                duration: movie.duration || existing.duration,
                durationSeconds: movie.durationSeconds || existing.durationSeconds,
                watchCount: existing.watchCount + 1,
                watchedAtMs: Date.now(),
              }
            : {
                id: makeSafeMovieId('local', movie.id),
                movieId: movie.id,
                source: 'archive',
                title: movie.title,
                creator: movie.creator,
                year: movie.year,
                thumbnail: movie.thumbnail,
                duration: movie.duration,
                durationSeconds: movie.durationSeconds,
                progressSeconds: 0,
                folder: 'Filmes',
                note: '',
                favorite: false,
                watchCount: 1,
                watchedAtMs: Date.now(),
              };
          const next = [entry, ...prev.filter((m) => m.movieId !== movie.id)];
          saveLocalMovieHistory(next);
          return next;
        });
      }
    },
    [user, movieHistory, showToast]
  );

  const handleUpdateMovieEntry = useCallback(
    async (
      id: string,
      patch: Partial<Pick<MovieHistoryItem, 'folder' | 'note' | 'favorite' | 'progressSeconds'>>
    ) => {
      setMovieHistory((prev) => {
        const next = prev.map((item) => (item.id === id ? { ...item, ...patch } : item));
        if (!user) saveLocalMovieHistory(next);
        return next;
      });
      if (user) {
        try {
          await updateMovieHistoryEntry(id, patch);
        } catch {
          // Ignore silent progress save errors
        }
      }
    },
    [user]
  );

  const handleDeleteMovieEntry = useCallback(
    async (id: string) => {
      setMovieHistory((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (!user) saveLocalMovieHistory(next);
        return next;
      });
      if (user) {
        try {
          await deleteMovieHistoryEntry(id);
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      }
    },
    [user, showToast]
  );

  const handleClearMovieHistory = useCallback(async () => {
    setMovieHistory([]);
    if (!user) {
      saveLocalMovieHistory([]);
      showToast('Histórico de filmes limpo.');
      return;
    }
    try {
      await clearAllMovieHistory(user.uid);
      showToast('Histórico de filmes limpo na nuvem.');
    } catch (err) {
      if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
    }
  }, [user, showToast]);

  const currentMovieHistoryEntry = useMemo(() => {
    if (!currentMovie) return undefined;
    return movieHistory.find((m) => m.movieId === currentMovie.id);
  }, [currentMovie, movieHistory]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (view === 'redecanais') return;
    if (view === 'movies' || view === 'watch-movie') {
      const directId = extractYouTubeVideoId(searchInput);
      if (directId) {
        performSearch(searchInput, true);
        return;
      }
      setView('movies');
      moviesBootedRef.current = true;
      searchMovies(searchInput);
      return;
    }
    performSearch(searchInput, true);
  };

  const handleUpdatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      setPreferences((prev) => {
        const next: UserPreferences = { ...prev, ...patch };
        if (!user) {
          saveLocalPreferences(next);
        } else {
          persistUserPreferences(user.uid, next).catch((err) => {
            if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
          });
        }
        return next;
      });
    },
    [user, showToast]
  );

  const handleSegmentSkipped = useCallback(
    (secondsSaved: number) => {
      const safeSec = Math.max(0, Math.round(secondsSaved));
      // Update global saved counters
      setPreferences((prev) => {
        const next: UserPreferences = {
          ...prev,
          totalSecondsSkipped: prev.totalSecondsSkipped + safeSec,
          totalSegmentsSkipped: prev.totalSegmentsSkipped + 1,
        };
        if (user) {
          persistUserPreferences(user.uid, next).catch(() => {});
        } else {
          saveLocalPreferences(next);
        }
        return next;
      });

      // Update active video entry saved counters
      if (currentVideo) {
        setWatchHistory((prev) => {
          const next = prev.map((item) => {
            if (item.videoId !== currentVideo.videoId) return item;
            const updated = {
              ...item,
              skippedSeconds: item.skippedSeconds + safeSec,
              skippedCount: item.skippedCount + 1,
            };
            if (user) {
              updateWatchHistoryEntry(item.id, {
                skippedSeconds: updated.skippedSeconds,
                skippedCount: updated.skippedCount,
              }).catch(() => {});
            }
            return updated;
          });
          if (!user) saveLocalWatchHistory(next);
          return next;
        });
      }
    },
    [currentVideo, user]
  );

  const currentHistoryEntry = useMemo(() => {
    if (!currentVideo) return undefined;
    return watchHistory.find((w) => w.videoId === currentVideo.videoId);
  }, [currentVideo, watchHistory]);

  const handleUpdateWatchEntry = useCallback(
    async (
      id: string,
      patch: Partial<Pick<WatchHistoryItem, 'folder' | 'note' | 'favorite'>>
    ) => {
      setWatchHistory((prev) => {
        const next = prev.map((item) => (item.id === id ? { ...item, ...patch } : item));
        if (!user) saveLocalWatchHistory(next);
        return next;
      });
      if (user) {
        try {
          await updateWatchHistoryEntry(id, patch);
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      }
    },
    [user, showToast]
  );

  const handleDeleteWatchEntry = useCallback(
    async (id: string) => {
      setWatchHistory((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (!user) saveLocalWatchHistory(next);
        return next;
      });
      if (user) {
        try {
          await deleteWatchHistoryEntry(id);
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      }
    },
    [user, showToast]
  );

  const handleClearWatchHistory = useCallback(async () => {
    setWatchHistory([]);
    if (!user) {
      saveLocalWatchHistory([]);
      showToast('Histórico de vídeos limpo.');
      return;
    }
    try {
      await clearAllWatchHistory(user.uid);
      showToast('Histórico de vídeos limpo na nuvem.');
    } catch (err) {
      if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
    }
  }, [user, showToast]);

  const handleTogglePinSearch = useCallback(
    async (id: string, pinned: boolean) => {
      setSearchHistory((prev) => {
        const next = prev
          .map((item) => (item.id === id ? { ...item, pinned } : item))
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return b.searchedAtMs - a.searchedAtMs;
          });
        if (!user) saveLocalSearchHistory(next);
        return next;
      });
      if (user) {
        try {
          await togglePinSearchHistory(id, pinned);
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      }
    },
    [user, showToast]
  );

  const handleDeleteSearchEntry = useCallback(
    async (id: string) => {
      setSearchHistory((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (!user) saveLocalSearchHistory(next);
        return next;
      });
      if (user) {
        try {
          await deleteSearchHistoryEntry(id);
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      }
    },
    [user, showToast]
  );

  const handleClearSearchHistory = useCallback(async () => {
    setSearchHistory([]);
    if (!user) {
      saveLocalSearchHistory([]);
      showToast('Histórico de pesquisas limpo.');
      return;
    }
    try {
      await clearAllSearchHistory(user.uid);
      showToast('Histórico de pesquisas limpo na nuvem.');
    } catch (err) {
      if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
    }
  }, [user, showToast]);

  const handleAddCustomSkip = useCallback(
    async (start: number, end: number, category: SkipCategory, label: string) => {
      if (!currentVideo) return;
      if (user) {
        try {
          const created = await createCustomSkip(
            user.uid,
            currentVideo.videoId,
            start,
            end,
            category,
            label
          );
          setCustomSegments((prev) => [...prev, created].sort((a, b) => a.startTime - b.startTime));
          showToast('Trecho manual salvo na nuvem.');
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      } else {
        const seg: SkipSegment = {
          id: `custom_${Date.now()}`,
          startTime: start,
          endTime: end,
          category,
          label: label || SKIP_CATEGORY_META[category].label,
          source: 'custom',
        };
        setCustomSegments((prev) => {
          const next = [...prev, seg].sort((a, b) => a.startTime - b.startTime);
          saveLocalCustomSkips(currentVideo.videoId, next);
          return next;
        });
        showToast('Trecho manual salvo.');
      }
    },
    [currentVideo, user, showToast]
  );

  const handleDeleteCustomSkip = useCallback(
    async (id: string) => {
      if (!currentVideo) return;
      setCustomSegments((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (!user) saveLocalCustomSkips(currentVideo.videoId, next);
        return next;
      });
      if (user) {
        try {
          await deleteCustomSkip(id);
        } catch {
          showToast('Erro ao remover trecho manual.');
        }
      }
    },
    [currentVideo, user, showToast]
  );

  const handleSignIn = async () => {
    setAuthBusy(true);
    try {
      await signInWithGoogle();
      showToast('Conta conectada. Histórico sincronizado na nuvem.');
    } catch {
      showToast('Login cancelado ou bloqueado pelo navegador.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      showToast('Você saiu da sua conta.');
    } finally {
      setAuthBusy(false);
    }
  };

  // Up next queue (results excluding active video, falling back to watch history)
  const upNextVideos = useMemo(() => {
    const activeId = currentVideo?.videoId;
    const fromSearch = searchResults.filter((v) => v.videoId !== activeId);
    if (fromSearch.length > 0) return fromSearch.slice(0, 12);
    return watchHistory
      .filter((w) => w.videoId !== activeId)
      .slice(0, 10)
      .map((w) => ({
        videoId: w.videoId,
        title: w.title,
        channelName: w.channelName,
        thumbnail: w.thumbnail,
        duration: w.duration,
        durationSeconds: w.durationSeconds,
        views: '',
        publishedTime: '',
      }));
  }, [currentVideo, searchResults, watchHistory]);

  const handleVideoEnded = useCallback(() => {
    if (upNextVideos.length > 0) {
      openVideo(upNextVideos[0]);
    }
  }, [upNextVideos, openVideo]);

  const navItems: Array<{ id: AppView; label: string; icon: typeof Compass; hidden?: boolean }> = [
    { id: 'explore', label: 'Explorar', icon: Compass },
    { id: 'movies', label: 'Filmes', icon: Film },
    { id: 'redecanais', label: 'Streaming externo', icon: Play },
    { id: 'watch', label: 'Assistindo', icon: Play, hidden: !currentVideo },
    { id: 'history', label: 'Histórico', icon: History },
    { id: 'settings', label: 'Ajustes de pulos', icon: SlidersHorizontal },
  ];

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F4F5F7]">
      {/* Top Bar (compact on mobile to keep combined sticky chrome under 15%) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-white/8 bg-[#0C0D10]/95 px-3 pt-safe backdrop-blur-md lg:h-16 lg:gap-8 lg:px-6">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Abrir navegação"
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-[#969BA8] hover:bg-white/8 hover:text-white"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => setView('explore')}
            className="font-display text-lg font-bold tracking-tight text-[#F4F5F7] sm:text-xl whitespace-nowrap shrink-0"
          >
            Corto
          </button>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex min-w-0 flex-1 max-w-2xl">
          <div className="relative flex w-full items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#666C7A]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={
                view === 'movies' || view === 'watch-movie'
                  ? 'Buscar filme no catálogo...'
                  : 'Pesquise ou cole link...'
              }
              className="h-10 w-full rounded-l-lg border border-r-0 border-white/10 bg-[#13151A] pr-8 pl-9 text-sm text-[#F4F5F7] placeholder:text-[#666C7A] outline-none transition-colors focus:border-white/25"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 text-[#666C7A] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={isSearching}
            className="h-10 rounded-r-lg border border-white/10 bg-[#181B22] px-3 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631] disabled:opacity-60 sm:px-4 whitespace-nowrap shrink-0"
          >
            Buscar
          </button>
        </form>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton variant="compact" />
          {user ? (
            <div className="flex items-center gap-2.5">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Perfil'}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 rounded-full object-cover ring-1 ring-white/15"
                />
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1E222B] text-xs font-semibold text-white">
                  {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                </div>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                disabled={authBusy}
                title="Sair"
                className="hidden h-9 items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] transition-colors hover:bg-[#1E222B] hover:text-white sm:inline-flex whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sair
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleSignIn}
              disabled={authBusy}
              className="h-9 rounded-lg bg-[#E5484D] px-4 text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              Entrar
            </button>
          )}
        </div>
      </header>

      <div className="flex">
        {/* Sidebar Navigation (Desktop fixed rail + Mobile overlay) */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-16 left-0 z-20 flex' : 'hidden'
          } w-60 shrink-0 flex-col justify-between border-r border-white/8 bg-[#0C0D10] p-4 lg:sticky lg:top-16 lg:flex lg:h-[calc(100vh-4rem)]`}
        >
          <div className="flex flex-col gap-6 overflow-y-auto">
            <nav className="flex flex-col gap-1" aria-label="Navegação principal">
              {navItems
                .filter((i) => !i.hidden)
                .map((item) => {
                  const Icon = item.icon;
                  const active = view === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setView(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#181B22] text-white'
                          : 'text-[#969BA8] hover:bg-white/[0.04] hover:text-[#F4F5F7]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </nav>

            {searchHistory.length > 0 && (
              <div className="border-t border-white/8 pt-4">
                <p className="px-3 text-xs font-medium text-[#666C7A]">Pesquisas recentes</p>
                <div className="mt-2 flex flex-col gap-0.5">
                  {searchHistory.slice(0, 6).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => performSearch(s.query, true)}
                      className="flex items-center gap-2.5 rounded-md px-3 py-1.5 text-left text-xs text-[#969BA8] transition-colors hover:bg-white/[0.04] hover:text-white"
                    >
                      <Search className="h-3 w-3 shrink-0 text-[#666C7A]" />
                      <span className="truncate">{s.query}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Install Prompt + Saved Time Summary */}
          <div className="mt-6 space-y-4 border-t border-white/8 pt-4 px-2">
            <PWAInstallButton variant="sidebar" />
            <div>
              <p className="text-[11px] text-[#666C7A]">Tempo economizado</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-[#F4F5F7] tabular-nums">
                {formatSavedDuration(preferences.totalSecondsSkipped)}
              </p>
              <p className="mt-0.5 text-[11px] text-[#666C7A] tabular-nums">
                {preferences.totalSegmentsSkipped} trecho
                {preferences.totalSegmentsSkipped === 1 ? '' : 's'} pulado
                {preferences.totalSegmentsSkipped === 1 ? '' : 's'}
              </p>
            </div>
          </div>
        </aside>

        {/* Mobile Backdrop */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 top-14 z-10 bg-black/60 lg:hidden"
            aria-hidden="true"
          />
        )}

        {/* Main Content Viewport */}
        <main className="min-w-0 flex-1 px-4 py-5 pb-24 sm:px-6 lg:px-8 lg:py-7 lg:pb-8">
          {view === 'explore' && (
            <div className="mx-auto w-full max-w-[1400px]">
              {/* Interactive Topic Shortcuts */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-2">
                {TOPIC_SHORTCUTS.map((topic) => {
                  const isActive = activeQuery.toLowerCase() === topic.toLowerCase();
                  return (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => performSearch(topic, true)}
                      className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-[#F4F5F7] text-[#0C0D10]'
                          : 'bg-[#181B22] text-[#969BA8] hover:bg-[#222631] hover:text-white'
                      }`}
                    >
                      {topic}
                    </button>
                  );
                })}
              </div>

              {/* Section Header */}
              <div className="mt-5 flex items-baseline justify-between gap-4 border-b border-white/8 pb-3">
                <h1 className="font-display text-lg font-semibold text-[#F4F5F7] truncate">
                  {activeQuery ? `Resultados para "${activeQuery}"` : 'Explorar vídeos'}
                </h1>
                {!isSearching && searchResults.length > 0 && (
                  <span className="shrink-0 font-mono text-xs text-[#666C7A] tabular-nums">
                    {searchResults.length} vídeos
                  </span>
                )}
              </div>

              {/* Error State */}
              {searchError && (
                <div className="mt-8 rounded-lg border border-white/10 bg-[#13151A] p-6 text-center">
                  <p className="text-sm text-[#D1D5DB]">{searchError}</p>
                  <button
                    type="button"
                    onClick={() => performSearch(activeQuery || 'Documentários em português', false)}
                    className="mt-4 rounded-lg bg-[#E5484D] px-4 py-2 text-xs font-medium text-white hover:bg-[#EF5A5F]"
                  >
                    Tentar novamente
                  </button>
                </div>
              )}

              {/* Loading Skeletons */}
              {isSearching && (
                <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className="animate-pulse">
                      <div className="aspect-video w-full rounded-lg bg-[#181B22]" />
                      <div className="mt-3 h-4 w-5/6 rounded bg-[#181B22]" />
                      <div className="mt-2 h-3 w-2/3 rounded bg-[#13151A]" />
                    </div>
                  ))}
                </div>
              )}

              {/* Results Grid */}
              {!isSearching && !searchError && searchResults.length > 0 && (
                <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {searchResults.map((video) => (
                    <VideoCard key={video.videoId} video={video} onSelect={openVideo} />
                  ))}
                </div>
              )}

              {/* Empty Search State */}
              {!isSearching && !searchError && searchResults.length === 0 && (
                <div className="mt-16 text-center">
                  <Search className="mx-auto h-8 w-8 text-[#666C7A]" />
                  <p className="mt-3 text-sm font-medium text-[#D1D5DB]">
                    Nenhum vídeo encontrado
                  </p>
                  <p className="mt-1 text-xs text-[#666C7A]">
                    Tente outro termo de pesquisa ou cole diretamente o link de um vídeo do YouTube acima.
                  </p>
                </div>
              )}
            </div>
          )}

          {view === 'watch' && currentVideo && (
            <div className="mx-auto w-full max-w-[1440px]">
              <div
                className={`grid gap-8 ${
                  theaterMode ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-[1fr_360px]'
                }`}
              >
                <div className="min-w-0">
                  <YouTubePlayer
                    video={currentVideo}
                    sponsorSegments={sponsorSegments}
                    customSegments={customSegments}
                    loadingSegments={loadingSegments}
                    preferences={preferences}
                    historyEntry={currentHistoryEntry}
                    theaterMode={theaterMode}
                    onToggleTheater={() => setTheaterMode((v) => !v)}
                    onToggleAutoSkip={() =>
                      handleUpdatePreferences({ autoSkipEnabled: !preferences.autoSkipEnabled })
                    }
                    onChangePlaybackRate={(rate) =>
                      handleUpdatePreferences({ playbackRate: rate })
                    }
                    onSegmentSkipped={handleSegmentSkipped}
                    onToggleFavorite={() => {
                      if (currentHistoryEntry) {
                        handleUpdateWatchEntry(currentHistoryEntry.id, {
                          favorite: !currentHistoryEntry.favorite,
                        });
                      }
                    }}
                    onChangeFolder={(folder) => {
                      if (currentHistoryEntry) {
                        handleUpdateWatchEntry(currentHistoryEntry.id, { folder });
                        showToast(`Movido para "${folder}".`);
                      }
                    }}
                    onSaveNote={(note) => {
                      if (currentHistoryEntry) {
                        handleUpdateWatchEntry(currentHistoryEntry.id, { note });
                      }
                    }}
                    onAddCustomSkip={handleAddCustomSkip}
                    onDeleteCustomSkip={handleDeleteCustomSkip}
                    onVideoEnded={handleVideoEnded}
                  />
                </div>

                {/* Up Next Queue */}
                {upNextVideos.length > 0 && (
                  <aside className="min-w-0">
                    <h2 className="mb-3 font-display text-sm font-semibold text-[#F4F5F7]">
                      A seguir
                    </h2>
                    <div
                      className={
                        theaterMode
                          ? 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'
                          : 'flex flex-col gap-1'
                      }
                    >
                      {upNextVideos.map((v) => (
                        <VideoCard key={v.videoId} video={v} onSelect={openVideo} compact />
                      ))}
                    </div>
                  </aside>
                )}
              </div>
            </div>
          )}

          {view === 'movies' && (
            <MoviesView
              movies={movies}
              activeQuery={movieQuery}
              isLoading={isLoadingMovies}
              error={movieError}
              onSearch={searchMovies}
              onSelectMovie={openMovie}
            />
          )}

          {view === 'watch-movie' && currentMovie && (
            <MoviePlayer
              movie={currentMovie}
              loading={loadingMovieDetail}
              historyEntry={currentMovieHistoryEntry}
              defaultPlaybackRate={preferences.playbackRate}
              onBack={() => setView('movies')}
              onToggleFavorite={() => {
                if (currentMovieHistoryEntry) {
                  handleUpdateMovieEntry(currentMovieHistoryEntry.id, {
                    favorite: !currentMovieHistoryEntry.favorite,
                  });
                }
              }}
              onChangeFolder={(folder) => {
                if (currentMovieHistoryEntry) {
                  handleUpdateMovieEntry(currentMovieHistoryEntry.id, { folder });
                  showToast(`Movido para "${folder}".`);
                }
              }}
              onSaveNote={(note) => {
                if (currentMovieHistoryEntry) {
                  handleUpdateMovieEntry(currentMovieHistoryEntry.id, { note });
                }
              }}
              onSaveProgress={(progressSeconds) => {
                if (currentMovieHistoryEntry) {
                  handleUpdateMovieEntry(currentMovieHistoryEntry.id, { progressSeconds });
                }
              }}
            />
          )}

          {view === 'redecanais' && <RedeCanaisView />}

          {view === 'history' && (
            <HistoryView
              watchHistory={watchHistory}
              movieHistory={movieHistory}
              searchHistory={searchHistory}
              isSignedIn={Boolean(user)}
              onPlayVideo={(item) =>
                openVideo({
                  videoId: item.videoId,
                  title: item.title,
                  channelName: item.channelName,
                  thumbnail: item.thumbnail,
                  duration: item.duration,
                  durationSeconds: item.durationSeconds,
                  views: '',
                  publishedTime: '',
                })
              }
              onPlayMovie={(item) =>
                openMovie({
                  id: item.movieId,
                  source: 'archive',
                  title: item.title,
                  creator: item.creator,
                  year: item.year,
                  description: '',
                  thumbnail: item.thumbnail,
                  duration: item.duration,
                  durationSeconds: item.durationSeconds,
                  downloads: 0,
                })
              }
              onRunSearch={(q) => performSearch(q, true)}
              onUpdateWatchEntry={handleUpdateWatchEntry}
              onUpdateMovieEntry={handleUpdateMovieEntry}
              onDeleteWatchEntry={handleDeleteWatchEntry}
              onDeleteMovieEntry={handleDeleteMovieEntry}
              onClearWatchHistory={handleClearWatchHistory}
              onClearMovieHistory={handleClearMovieHistory}
              onTogglePinSearch={handleTogglePinSearch}
              onDeleteSearchEntry={handleDeleteSearchEntry}
              onClearSearchHistory={handleClearSearchHistory}
              onSignIn={handleSignIn}
            />
          )}

          {view === 'settings' && (
            <SettingsView preferences={preferences} onUpdate={handleUpdatePreferences} />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-zone navigation for standalone/mobile app) */}
      <nav
        aria-label="Navegação móvel"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-white/8 bg-[#0C0D10]/95 pb-safe backdrop-blur-md lg:hidden"
      >
        <div
          className={`grid h-14 items-center ${
            currentVideo ? 'grid-cols-6' : 'grid-cols-5'
          }`}
        >
          {navItems
            .filter((i) => !i.hidden)
            .map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              const shortLabel = item.id === 'settings' ? 'Ajustes' : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setView(item.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                    active ? 'text-[#E5484D]' : 'text-[#969BA8] hover:text-white'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" />
                  <span className="text-[10px] font-medium tracking-tight">{shortLabel}</span>
                </button>
              );
            })}
        </div>
      </nav>

      {/* Offline Connectivity Notice */}
      <OfflineBanner />

      {/* Transient Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-20 left-4 z-50 rounded-lg border border-white/12 bg-[#181B22] px-4 py-2.5 text-center text-xs font-medium text-[#F4F5F7] shadow-xl sm:left-auto sm:right-5 sm:text-left lg:bottom-5"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
