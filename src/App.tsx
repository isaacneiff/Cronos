import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Compass,
  Film,
  Headphones,
  History,
  Home,
  ListMusic,
  Loader2,
  LogOut,
  Menu,
  Pause,
  Play,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  ActivePlaylistQueue,
  AppView,
  AudioTrack,
  MusicPreferences,
  Playlist,
  PlaylistItem,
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
  addVideoToPlaylistDoc,
  clearAllSearchHistory,
  clearAllWatchHistory,
  createCustomSkip,
  createPlaylistDoc,
  deleteCustomSkip,
  deletePlaylistDoc,
  deleteSearchHistoryEntry,
  deleteWatchHistoryEntry,
  fetchCustomSkipsForVideo,
  fetchPlaylistItems,
  fetchPlaylists,
  fetchSearchHistory,
  fetchUserPreferences,
  fetchWatchHistory,
  loadLocalCustomSkips,
  loadLocalPlaylists,
  loadLocalPreferences,
  loadLocalSearchHistory,
  loadLocalWatchHistory,
  persistUserPreferences,
  removeVideoFromPlaylistDoc,
  saveLocalCustomSkips,
  saveLocalPlaylists,
  saveLocalPreferences,
  saveLocalSearchHistory,
  saveLocalWatchHistory,
  swapPlaylistItemPositionsDoc,
  togglePinSearchHistory,
  updatePlaylistMetadataDoc,
  updateWatchHistoryEntry,
  upsertSearchHistoryEntry,
  upsertWatchHistoryEntry,
} from './lib/storage';
import {
  extractYouTubeVideoId,
  formatSavedDuration,
  makeSafePlaylistId,
  makeSafeSearchId,
  makeSafeWatchId,
  sanitizeThumbnailUrl,
} from './lib/validation';
import { VideoCard } from './components/VideoCard';
import { YouTubePlayer, type YouTubePlayerHandle } from './components/YouTubePlayer';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';
import { MoviesView } from './components/MoviesView';
import { AudioPlayerView } from './components/AudioPlayerView';
import { PlaylistsView } from './components/PlaylistsView';
import { PlaylistPickerModal } from './components/PlaylistPickerModal';
import { HomeView } from './components/HomeView';
import { ChannelView } from './components/ChannelView';
import { isPhoneOrTabletOS } from './lib/device';
import { CronosLogo } from './components/CronosLogo';
import {
  buildHomeTasteChips,
  buildTasteRecommendationPlan,
  hasMusicPreferences,
  isCleanRecommendationTrack,
  loadMusicPreferences,
  sanitizeMusicPreferences,
  saveMusicPreferences,
  type HomeTasteChip,
} from './lib/musicPrefs';

type SearchFilter = 'relevant' | 'recent' | 'views' | 'live' | 'long';

const SEARCH_FILTERS: Array<{ id: SearchFilter; label: string }> = [
  { id: 'relevant', label: 'Relevantes' },
  { id: 'recent', label: 'Mais recentes' },
  { id: 'views', label: 'Mais vistos' },
  { id: 'live', label: 'Ao vivo' },
  { id: 'long', label: 'Longos (+20min)' },
];

const TOPIC_SHORTCUTS = [
  'MPB',
  'Sertanejo',
  'Pop',
  'Rock',
  'Rap & Trap',
  'Pagode & Samba',
  'Eletrônica',
  'Lo-fi',
  'Ao vivo',
  'Acústico',
  'Documentários',
  'Tecnologia',
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [view, setView] = useState<AppView>('home');
  const [selectedChannel, setSelectedChannel] = useState<{ name: string; videoId?: string } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<SearchFilter>('relevant');
  const [searchResults, setSearchResults] = useState<VideoItem[]>([]);
  const [searchNextToken, setSearchNextToken] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMoreSearch, setIsLoadingMoreSearch] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([]);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLFormElement | null>(null);

  const [currentVideo, setCurrentVideo] = useState<VideoItem | null>(null);
  const ytPlayerRef = useRef<YouTubePlayerHandle | null>(null);
  const [lastActiveMedia, setLastActiveMedia] = useState<'youtube' | 'audio'>('youtube');
  const [autoPlayEnabled, setAutoPlayEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('cronos_autoplay_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [playStack, setPlayStack] = useState<VideoItem[]>([]);
  const [upNextQueue, setUpNextQueue] = useState<VideoItem[]>([]);
  const [sponsorSegments, setSponsorSegments] = useState<SkipSegment[]>([]);
  const [customSegments, setCustomSegments] = useState<SkipSegment[]>([]);
  const [loadingSegments, setLoadingSegments] = useState(false);

  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);

  const [dataReady, setDataReady] = useState(false);

  // Music-first personalized home state
  const [musicPrefs, setMusicPrefs] = useState<MusicPreferences>(() => loadMusicPreferences());
  const [homeRecs, setHomeRecs] = useState<VideoItem[]>([]);
  const [activeTasteChip, setActiveTasteChip] = useState<HomeTasteChip | null>(null);
  const [isLoadingHomeRecs, setIsLoadingHomeRecs] = useState(false);
  const [homeRecsError, setHomeRecsError] = useState('');
  const homeRecsBootedRef = useRef(false);
  const homeRecsRotationRef = useRef(0);

  // Custom playlists state (Cloud Firestore when signed in, localStorage for guests)
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistItemsById, setPlaylistItemsById] = useState<Record<string, PlaylistItem[]>>({});
  const [pickerVideo, setPickerVideo] = useState<VideoItem | null>(null);
  const [activePlaylistQueue, setActivePlaylistQueue] = useState<ActivePlaylistQueue | null>(null);
  const [repeatPlaylist, setRepeatPlaylist] = useState(false);

  // Free full-length YouTube movies catalog state
  const [movies, setMovies] = useState<VideoItem[]>([]);
  const [movieQuery, setMovieQuery] = useState('');
  const [movieNextToken, setMovieNextToken] = useState<string | null>(null);
  const [isLoadingMovies, setIsLoadingMovies] = useState(false);
  const [isLoadingMoreMovies, setIsLoadingMoreMovies] = useState(false);
  const [movieError, setMovieError] = useState('');
  const moviesBootedRef = useRef(false);

  // Mobile-only (iPhone / Android) native HTML5 <audio> player for local music files
  const isMobileOS = useMemo(() => isPhoneOrTabletOS(), []);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [localTracks, setLocalTracks] = useState<AudioTrack[]>([]);
  const localObjectUrlsRef = useRef<Set<string>>(new Set());
  const [audioQueue, setAudioQueue] = useState<AudioTrack[]>([]);
  const [activeAudioTrack, setActiveAudioTrack] = useState<AudioTrack | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioPlaybackRate, setAudioPlaybackRate] = useState(1);
  const audioQueueRef = useRef<AudioTrack[]>([]);
  const activeAudioTrackRef = useRef<AudioTrack | null>(null);
  const audioPlaybackRateRef = useRef(1);

  useEffect(() => {
    audioQueueRef.current = audioQueue;
    activeAudioTrackRef.current = activeAudioTrack;
    audioPlaybackRateRef.current = audioPlaybackRate;
  }, [audioQueue, activeAudioTrack, audioPlaybackRate]);

  // Promote iOS 17+ audio session to media playback (bypasses Silent switch & enables lock-screen audio)
  useEffect(() => {
    if (!isMobileOS || typeof navigator === 'undefined') return;
    const nav = navigator as unknown as { audioSession?: { type: string } };
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        // Ignore unsupported browsers
      }
    }
  }, [isMobileOS]);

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
      setDataReady(false);
      homeRecsBootedRef.current = false;
      if (user) {
        try {
          const [prefs, watches, searches, cloudPlaylists] = await Promise.all([
            fetchUserPreferences(user.uid),
            fetchWatchHistory(user.uid),
            fetchSearchHistory(user.uid),
            fetchPlaylists(user.uid),
          ]);
          if (cancelled) return;
          const localMusic = loadMusicPreferences();
          const hasCloudMusic =
            prefs.musicOnboardingDone === true ||
            (Array.isArray(prefs.favoriteGenres) && prefs.favoriteGenres.length > 0) ||
            (Array.isArray(prefs.favoriteArtists) && prefs.favoriteArtists.length > 0);
          if (hasCloudMusic) {
            const resolvedMusic = saveMusicPreferences(
              sanitizeMusicPreferences({
                genres: prefs.favoriteGenres,
                artists: prefs.favoriteArtists,
                onboardingDone: prefs.musicOnboardingDone ?? true,
                updatedAtMs: Date.now(),
              })
            );
            setMusicPrefs(resolvedMusic);
            setPreferences({
              ...prefs,
              favoriteGenres: resolvedMusic.genres,
              favoriteArtists: resolvedMusic.artists,
              musicOnboardingDone: true,
            });
          } else if (localMusic.onboardingDone) {
            const mergedPrefs: UserPreferences = {
              ...prefs,
              favoriteGenres: localMusic.genres,
              favoriteArtists: localMusic.artists,
              musicOnboardingDone: true,
            };
            setMusicPrefs(localMusic);
            setPreferences(mergedPrefs);
            persistUserPreferences(user.uid, mergedPrefs).catch(() => {});
          } else {
            setPreferences(prefs);
          }
          setWatchHistory(watches);
          setSearchHistory(searches);
          setPlaylists(cloudPlaylists);
          setPlaylistItemsById({});
        } catch (err) {
          if (cancelled) return;
          if (isQuotaError(err)) {
            showToast('Limite diário do banco de dados atingido. Usando armazenamento local.');
          } else {
            showToast('Não foi possível sincronizar o histórico agora.');
          }
          setPreferences(loadLocalPreferences());
          setWatchHistory(loadLocalWatchHistory());
          setSearchHistory(loadLocalSearchHistory());
          const localPl = loadLocalPlaylists();
          setPlaylists(localPl);
          const map: Record<string, PlaylistItem[]> = {};
          localPl.forEach((p) => {
            map[p.id] = p.items || [];
          });
          setPlaylistItemsById(map);
        }
      } else {
        setPreferences(loadLocalPreferences());
        setWatchHistory(loadLocalWatchHistory());
        setSearchHistory(loadLocalSearchHistory());
        const localPl = loadLocalPlaylists();
        setPlaylists(localPl);
        const map: Record<string, PlaylistItem[]> = {};
        localPl.forEach((p) => {
          map[p.id] = p.items || [];
        });
        setPlaylistItemsById(map);
      }
      if (!cancelled) {
        setDataReady(true);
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

  const handlePauseLocalAudio = useCallback(() => {
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setLastActiveMedia('youtube');
  }, []);

  const handleCloseYouTube = useCallback(() => {
    ytPlayerRef.current?.pause();
    setCurrentVideo(null);
    setActivePlaylistQueue(null);
    setUpNextQueue([]);
    setSponsorSegments([]);
    setCustomSegments([]);
    if (view === 'watch') {
      setView('home');
    }
  }, [view]);

  const seedUpNextQueue = useCallback(
    (selectedVideoId: string, sourceList: VideoItem[], fallbackPool: VideoItem[] = []) => {
      const idx = sourceList.findIndex((item) => item.videoId === selectedVideoId);
      const after =
        idx >= 0
          ? sourceList.slice(idx + 1)
          : sourceList.filter((item) => item.videoId !== selectedVideoId);

      const seen = new Set<string>([selectedVideoId, ...after.map((v) => v.videoId)]);
      const combined = [...after];
      for (const extra of fallbackPool) {
        if (!seen.has(extra.videoId)) {
          seen.add(extra.videoId);
          combined.push(extra);
        }
      }
      setUpNextQueue(combined.slice(0, 25));
    },
    []
  );

  const handleToggleAutoPlay = useCallback(() => {
    setAutoPlayEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cronos_autoplay_v1', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      showToast(next ? 'Reprodução automática ativada.' : 'Reprodução automática pausada.');
      return next;
    });
  }, [showToast]);

  const openVideo = useCallback(
    async (
      video: VideoItem,
      defaultFolder = 'Música',
      pushCurrentToStack = true,
      options?: { preserveView?: boolean }
    ) => {
      handlePauseLocalAudio();
      if (pushCurrentToStack && currentVideo && currentVideo.videoId !== video.videoId) {
        setPlayStack((prev) => [
          currentVideo,
          ...prev.filter((item) => item.videoId !== currentVideo.videoId),
        ].slice(0, 30));
      }
      setCurrentVideo(video);
      if (!options?.preserveView) {
        setView('watch');
        setMobileMenuOpen(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      setSponsorSegments([]);
      setCustomSegments([]);
      setLoadingSegments(true);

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
          const seedEntry =
            existing ||
            (defaultFolder !== 'Assistidos'
              ? ({ folder: defaultFolder, note: '' } as WatchHistoryItem)
              : undefined);
          const saved = await upsertWatchHistoryEntry(user.uid, video, seedEntry);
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
                folder: defaultFolder,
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
    [user, watchHistory, currentVideo, showToast, handlePauseLocalAudio]
  );

  // Close autocomplete dropdown when clicking outside the search box
  useEffect(() => {
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, []);

  // Debounced YouTube autocomplete suggestions
  useEffect(() => {
    const clean = searchInput.trim();
    if (!searchFocused || clean.length < 2 || Boolean(extractYouTubeVideoId(clean))) {
      setSearchSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/youtube/suggest?q=${encodeURIComponent(clean)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: string[] };
        if (Array.isArray(data.suggestions)) {
          setSearchSuggestions(data.suggestions);
        }
      } catch {
        // Ignore aborted or failed suggestion requests
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchInput, searchFocused]);

  const performSearch = useCallback(
    async (rawQuery: string, saveToHistory = true, filterOverride?: SearchFilter) => {
      const clean = rawQuery.trim();
      if (!clean) return;
      const effectiveFilter = filterOverride ?? searchFilter;
      if (filterOverride) {
        setSearchFilter(filterOverride);
      }
      setSearchFocused(false);
      setSearchSuggestions([]);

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
          setActivePlaylistQueue(null);
          seedUpNextQueue(video.videoId, homeRecs);
          await openVideo(video);
          return;
        } catch {
          setIsSearching(false);
          setActivePlaylistQueue(null);
          seedUpNextQueue(directId, homeRecs);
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

      setSelectedChannel(null);
      setView('explore');
      setMobileMenuOpen(false);
      setActiveQuery(clean);
      setSearchInput(clean);
      setSearchNextToken(null);
      setIsSearching(true);
      setSearchError('');

      try {
        const res = await fetch(
          `/api/youtube/search?q=${encodeURIComponent(clean)}&filter=${encodeURIComponent(effectiveFilter)}`
        );
        const data = (await res.json()) as {
          videos?: VideoItem[];
          nextToken?: string | null;
          error?: string;
        };
        if (!res.ok || !Array.isArray(data.videos)) {
          throw new Error(data.error || 'Erro ao pesquisar no YouTube.');
        }
        setSearchResults(data.videos);
        setSearchNextToken(data.nextToken || null);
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
        setSearchNextToken(null);
      } finally {
        setIsSearching(false);
      }
    },
    [openVideo, recordSearch, searchFilter]
  );

  const loadMoreSearchResults = useCallback(async () => {
    if (!searchNextToken || isLoadingMoreSearch || isSearching) return;
    setIsLoadingMoreSearch(true);
    try {
      const res = await fetch(
        `/api/youtube/search?q=${encodeURIComponent(activeQuery)}&filter=${encodeURIComponent(searchFilter)}&token=${encodeURIComponent(searchNextToken)}`
      );
      const data = (await res.json()) as {
        videos?: VideoItem[];
        nextToken?: string | null;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.videos)) {
        throw new Error(data.error || 'Não foi possível carregar mais resultados.');
      }
      setSearchResults((prev) => {
        const seen = new Set(prev.map((v) => v.videoId));
        const incoming = (data.videos || []).filter((v) => !seen.has(v.videoId));
        return [...prev, ...incoming];
      });
      setSearchNextToken(data.nextToken || null);
    } catch {
      showToast('Não foi possível carregar mais resultados agora.');
    } finally {
      setIsLoadingMoreSearch(false);
    }
  }, [searchNextToken, isLoadingMoreSearch, isSearching, activeQuery, searchFilter, showToast]);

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

    if (targetView === 'history' || targetView === 'settings' || targetView === 'explore' || targetView === 'home' || targetView === 'playlists' || targetView === 'movies') {
      setView(targetView);
    }
    // No unsolicited automatic search on boot: Home screen opens directly to user music preferences
  }, [performSearch]);

  const allPlaylistItems = useMemo(
    () => Object.values(playlistItemsById).flat(),
    [playlistItemsById]
  );

  const fetchHomeRecommendations = useCallback(
    async (
      chip: HomeTasteChip,
      overridePrefs?: MusicPreferences,
      overrideWatch?: WatchHistoryItem[],
      overrideSearch?: SearchHistoryItem[],
      overrideRotation?: number
    ) => {
      setActiveTasteChip(chip);
      setIsLoadingHomeRecs(true);
      setHomeRecsError('');
      try {
        const currentPrefs = overridePrefs || musicPrefs;
        const currentWatch = overrideWatch || watchHistory;
        const currentSearch = overrideSearch || searchHistory;
        const rotation =
          typeof overrideRotation === 'number' ? overrideRotation : homeRecsRotationRef.current;

        const plan = buildTasteRecommendationPlan(
          chip,
          currentPrefs,
          currentWatch,
          currentSearch,
          allPlaylistItems,
          rotation
        );

        if (plan.relatedSeedIds.length === 0 && plan.queries.length === 0) {
          setHomeRecs([]);
          return;
        }

        const enforceSingleSong = chip.type !== 'yt-search';

        const relatedRequests = plan.relatedSeedIds.map(async (seedId) => {
          const res = await fetch(`/api/youtube/related?id=${encodeURIComponent(seedId)}`);
          if (!res.ok) return [] as VideoItem[];
          const data = (await res.json()) as { videos?: VideoItem[] };
          const list = Array.isArray(data.videos) ? data.videos : [];
          return enforceSingleSong ? list.filter(isCleanRecommendationTrack) : list;
        });

        const searchRequests = plan.queries.map(async (q) => {
          const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
          const data = (await res.json()) as { videos?: VideoItem[]; error?: string };
          if (!res.ok || !Array.isArray(data.videos)) {
            throw new Error(data.error || 'Erro ao buscar recomendações.');
          }
          let list = data.videos;
          if (enforceSingleSong) {
            list = list.filter(isCleanRecommendationTrack);
            // When querying an artist name directly, reject unrelated videos that don't even match the artist
            if (chip.type !== 'genre') {
              const coreNeedle = q
                .replace(/\s+(official audio|ao vivo|clipe oficial|feat)$/i, '')
                .trim()
                .toLowerCase();
              if (coreNeedle.length >= 2) {
                const matched = list.filter(
                  (v) =>
                    v.title.toLowerCase().includes(coreNeedle) ||
                    v.channelName.toLowerCase().includes(coreNeedle)
                );
                if (matched.length > 0) {
                  list = matched;
                }
              }
            }
          }
          return list;
        });

        const [relatedSettled, searchSettled] = await Promise.all([
          Promise.allSettled(relatedRequests),
          Promise.allSettled(searchRequests),
        ]);

        const buckets: VideoItem[][] = [];
        let lastErr = '';

        // Put real YouTube related tracks first so recommendations closely match listened songs/artists
        for (const item of relatedSettled) {
          if (item.status === 'fulfilled' && item.value.length > 0) {
            buckets.push(item.value);
          }
        }
        for (const item of searchSettled) {
          if (item.status === 'fulfilled' && item.value.length > 0) {
            buckets.push(item.value);
          } else if (item.status === 'rejected' && item.reason instanceof Error) {
            lastErr = item.reason.message;
          }
        }

        if (buckets.length === 0) {
          throw new Error(lastErr || 'Erro ao buscar músicas para o seu perfil.');
        }

        // Round-robin interleave across real related + personalized search buckets
        const merged: VideoItem[] = [];
        const fallbackCandidates: VideoItem[] = [];
        const seen = new Set<string>();
        const historyVideoIds = new Set(currentWatch.map((w) => w.videoId));
        const maxLen = buckets.reduce((m, b) => Math.max(m, b.length), 0);

        for (let idx = 0; idx < maxLen && merged.length < 16; idx++) {
          for (const bucket of buckets) {
            const v = bucket[idx];
            if (!v || seen.has(v.videoId)) continue;
            seen.add(v.videoId);
            if (chip.type !== 'played' && historyVideoIds.has(v.videoId)) {
              // Keep as same-taste backfill only if too few unheard tracks exist
              fallbackCandidates.push(v);
              continue;
            }
            merged.push(v);
            if (merged.length >= 16) break;
          }
        }

        // Safety net: keep feed full using the SAME artist/taste candidates (never random genres)
        if (merged.length < 8 && fallbackCandidates.length > 0) {
          for (const v of fallbackCandidates) {
            merged.push(v);
            if (merged.length >= 12) break;
          }
        }

        setHomeRecs(merged);
      } catch (err) {
        setHomeRecsError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar músicas agora.'
        );
        setHomeRecs([]);
      } finally {
        setIsLoadingHomeRecs(false);
      }
    },
    [musicPrefs, watchHistory, searchHistory, allPlaylistItems]
  );

  // Load smart personalized Home tracks automatically once dataReady if user has saved preferences OR YouTube history
  useEffect(() => {
    if (!dataReady || homeRecsBootedRef.current) return;
    const hasHistory =
      watchHistory.length > 0 || searchHistory.length > 0 || allPlaylistItems.length > 0;
    if (!hasMusicPreferences(musicPrefs) && !hasHistory) return;
    homeRecsBootedRef.current = true;
    const chips = buildHomeTasteChips(musicPrefs, watchHistory, searchHistory, allPlaylistItems);
    if (chips.length > 0) {
      fetchHomeRecommendations(chips[0], musicPrefs, watchHistory, searchHistory, 0);
    }
  }, [dataReady, musicPrefs, watchHistory, searchHistory, allPlaylistItems, fetchHomeRecommendations]);

  const handleSaveMusicPrefs = useCallback(
    (next: MusicPreferences) => {
      const saved = saveMusicPreferences(next);
      setMusicPrefs(saved);
      homeRecsBootedRef.current = true;
      homeRecsRotationRef.current = 0;
      setPreferences((prev) => {
        const merged: UserPreferences = {
          ...prev,
          favoriteGenres: saved.genres,
          favoriteArtists: saved.artists,
          musicOnboardingDone: true,
        };
        if (user) {
          persistUserPreferences(user.uid, merged).catch((err) => {
            if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
          });
        }
        return merged;
      });
      const chips = buildHomeTasteChips(saved, watchHistory, searchHistory, allPlaylistItems);
      if (chips.length > 0) {
        fetchHomeRecommendations(chips[0], saved, watchHistory, searchHistory, 0);
      } else {
        setHomeRecs([]);
        setActiveTasteChip(null);
      }
      showToast('Preferências musicais salvas.');
    },
    [user, watchHistory, searchHistory, allPlaylistItems, fetchHomeRecommendations, showToast]
  );

  const searchMovies = useCallback(async (queryText: string) => {
    const clean = queryText.trim();
    setSearchFocused(false);
    setSearchSuggestions([]);
    setMovieQuery(clean);
    setMovieNextToken(null);
    setIsLoadingMovies(true);
    setMovieError('');
    try {
      const res = await fetch(`/api/youtube/movies?q=${encodeURIComponent(clean)}`);
      const data = (await res.json()) as {
        videos?: VideoItem[];
        nextToken?: string | null;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.videos)) {
        throw new Error(data.error || 'Erro ao buscar filmes gratuitos no YouTube.');
      }
      setMovies(data.videos);
      setMovieNextToken(data.nextToken || null);
    } catch (err) {
      setMovieError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os filmes gratuitos agora.'
      );
      setMovies([]);
      setMovieNextToken(null);
    } finally {
      setIsLoadingMovies(false);
    }
  }, []);

  const loadMoreMovies = useCallback(async () => {
    if (!movieNextToken || isLoadingMoreMovies || isLoadingMovies) return;
    setIsLoadingMoreMovies(true);
    try {
      const res = await fetch(
        `/api/youtube/movies?q=${encodeURIComponent(movieQuery)}&token=${encodeURIComponent(movieNextToken)}`
      );
      const data = (await res.json()) as {
        videos?: VideoItem[];
        nextToken?: string | null;
      };
      if (!res.ok || !Array.isArray(data.videos)) {
        throw new Error('Falha ao carregar mais filmes');
      }
      setMovies((prev) => {
        const seen = new Set(prev.map((m) => m.videoId));
        const incoming = (data.videos || []).filter((m) => !seen.has(m.videoId));
        return [...prev, ...incoming];
      });
      setMovieNextToken(data.nextToken || null);
    } catch {
      showToast('Não foi possível carregar mais filmes agora.');
    } finally {
      setIsLoadingMoreMovies(false);
    }
  }, [movieNextToken, isLoadingMoreMovies, isLoadingMovies, movieQuery, showToast]);

  useEffect(() => {
    if (view === 'movies' && !moviesBootedRef.current) {
      moviesBootedRef.current = true;
      searchMovies('');
    }
  }, [view, searchMovies]);

  // Clean up created local audio ObjectURLs on unmount
  useEffect(() => {
    const urls = localObjectUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const handlePlayAudioTrack = useCallback(
    (track: AudioTrack, queue: AudioTrack[]) => {
      // Prevent simultaneous playback with YouTube background player
      ytPlayerRef.current?.pause();
      setLastActiveMedia('audio');
      audioQueueRef.current = queue;
      activeAudioTrackRef.current = track;
      setAudioQueue(queue);
      setActiveAudioTrack(track);
      setAudioCurrentTime(0);
      setAudioDuration(0);

      // Ensure iOS media playback session right inside user gesture
      const nav = navigator as unknown as { audioSession?: { type: string } };
      if (nav.audioSession) {
        try {
          nav.audioSession.type = 'playback';
        } catch {
          // Ignore
        }
      }

      const el = audioRef.current;
      if (el) {
        const nextSrc = track.audioUrl;
        if (el.currentSrc !== nextSrc && el.src !== nextSrc) {
          el.src = nextSrc;
          el.load();
        }
        el.playbackRate = audioPlaybackRateRef.current || 1;
        const playPromise = el.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            setIsAudioPlaying(false);
            showToast('Toque em Play novamente para iniciar o áudio neste aparelho.');
          });
        }
      }
    },
    [showToast]
  );

  const handleToggleAudioPlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || !activeAudioTrack) return;
    if (el.paused) {
      ytPlayerRef.current?.pause();
      setLastActiveMedia('audio');
      el.play().catch(() => setIsAudioPlaying(false));
    } else {
      el.pause();
    }
  }, [activeAudioTrack]);

  const handleSeekAudioBy = useCallback((delta: number) => {
    const el = audioRef.current;
    if (!el) return;
    const max = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 999999;
    el.currentTime = Math.max(0, Math.min(max, el.currentTime + delta));
    setAudioCurrentTime(el.currentTime);
  }, []);

  const handleSeekAudioTo = useCallback((seconds: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, seconds);
    setAudioCurrentTime(el.currentTime);
  }, []);

  const activeAudioIndex = useMemo(() => {
    if (!activeAudioTrack) return -1;
    return audioQueue.findIndex((t) => t.id === activeAudioTrack.id);
  }, [audioQueue, activeAudioTrack]);

  const handlePrevAudioTrack = useCallback(() => {
    const el = audioRef.current;
    if (el && el.currentTime > 3) {
      el.currentTime = 0;
      setAudioCurrentTime(0);
      return;
    }
    if (activeAudioIndex > 0) {
      handlePlayAudioTrack(audioQueue[activeAudioIndex - 1], audioQueue);
    } else if (el) {
      el.currentTime = 0;
      setAudioCurrentTime(0);
    }
  }, [activeAudioIndex, audioQueue, handlePlayAudioTrack]);

  const handleNextAudioTrack = useCallback(() => {
    const q = audioQueueRef.current;
    const current = activeAudioTrackRef.current;
    if (!current || q.length === 0) return;
    const idx = q.findIndex((t) => t.id === current.id);
    if (idx >= 0 && idx < q.length - 1) {
      handlePlayAudioTrack(q[idx + 1], q);
    }
  }, [handlePlayAudioTrack]);

  const handleChangeAudioRate = useCallback((rate: number) => {
    setAudioPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  }, []);

  const handleAddLocalFiles = useCallback(
    (files: FileList) => {
      const added: AudioTrack[] = [];
      Array.from(files).forEach((file) => {
        const objectUrl = URL.createObjectURL(file);
        localObjectUrlsRef.current.add(objectUrl);
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
        added.push({
          id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          title: cleanTitle || file.name,
          artist: 'Áudio local do aparelho',
          artwork: '/pwa-512x512.png',
          audioUrl: objectUrl,
          source: 'local',
        });
      });
      if (added.length === 0) return;
      const nextList = [...added, ...localTracks];
      setLocalTracks(nextList);
      if (!activeAudioTrackRef.current) {
        // Call synchronously inside file-picker event to preserve iOS user-gesture activation
        handlePlayAudioTrack(added[0], nextList);
      }
      showToast(
        `${added.length} arquivo${added.length > 1 ? 's' : ''} pronto${added.length > 1 ? 's' : ''} para tela bloqueada.`
      );
    },
    [localTracks, handlePlayAudioTrack, showToast]
  );

  const handleRemoveLocalTrack = useCallback(
    (id: string) => {
      setLocalTracks((prev) => {
        const target = prev.find((t) => t.id === id);
        if (target && localObjectUrlsRef.current.has(target.audioUrl)) {
          URL.revokeObjectURL(target.audioUrl);
          localObjectUrlsRef.current.delete(target.audioUrl);
        }
        return prev.filter((t) => t.id !== id);
      });
      if (activeAudioTrack?.id === id) {
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.removeAttribute('src');
          audioRef.current.load();
        }
        setActiveAudioTrack(null);
        setIsAudioPlaying(false);
        setAudioCurrentTime(0);
        setAudioDuration(0);
      }
    },
    [activeAudioTrack]
  );

  const handleCloseAudioBar = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setActiveAudioTrack(null);
    setIsAudioPlaying(false);
    setAudioCurrentTime(0);
    setAudioDuration(0);
    if (currentVideo) {
      setLastActiveMedia('youtube');
    }
  }, [currentVideo]);

  // Native Media Session binding for iPhone / Android lock screen when playing <audio>
  useEffect(() => {
    if (!isMobileOS || !activeAudioTrack || lastActiveMedia !== 'audio') return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const resolveArtwork = (src?: string) => {
      const candidate = src || '/pwa-512x512.png';
      try {
        return new URL(candidate, window.location.origin).href;
      } catch {
        return candidate;
      }
    };
    try {
      ms.metadata = new MediaMetadata({
        title: activeAudioTrack.title,
        artist: activeAudioTrack.artist,
        album: 'CronosMusic · Arquivo local',
        artwork: [
          { src: resolveArtwork(activeAudioTrack.artwork), sizes: '512x512', type: 'image/png' },
        ],
      });
    } catch {
      // Ignore unsupported environments
    }
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported action
      }
    };
    safeSet('play', () => audioRef.current?.play().catch(() => {}));
    safeSet('pause', () => audioRef.current?.pause());
    safeSet('seekbackward', (d) => handleSeekAudioBy(-(d.seekOffset || 15)));
    safeSet('seekforward', (d) => handleSeekAudioBy(d.seekOffset || 30));
    safeSet('seekto', (d) => {
      if (typeof d.seekTime === 'number') handleSeekAudioTo(d.seekTime);
    });
    safeSet('previoustrack', () => handlePrevAudioTrack());
    safeSet('nexttrack', () => handleNextAudioTrack());

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('seekbackward', null);
      safeSet('seekforward', null);
      safeSet('seekto', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
    };
  }, [
    isMobileOS,
    activeAudioTrack,
    lastActiveMedia,
    handleSeekAudioBy,
    handleSeekAudioTo,
    handlePrevAudioTrack,
    handleNextAudioTrack,
  ]);

  useEffect(() => {
    if (!isMobileOS || !activeAudioTrack || lastActiveMedia !== 'audio') return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = isAudioPlaying ? 'playing' : 'paused';
    if (
      audioDuration > 0 &&
      Number.isFinite(audioDuration) &&
      'setPositionState' in navigator.mediaSession
    ) {
      try {
        const rate = audioPlaybackRate > 0 && Number.isFinite(audioPlaybackRate) ? audioPlaybackRate : 1;
        navigator.mediaSession.setPositionState({
          duration: audioDuration,
          playbackRate: rate,
          position: Math.min(audioDuration, Math.max(0, audioCurrentTime)),
        });
      } catch {
        // Ignore invalid position state
      }
    }
  }, [isMobileOS, activeAudioTrack, lastActiveMedia, isAudioPlaying, audioCurrentTime, audioDuration, audioPlaybackRate]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchFocused(false);
    setSearchSuggestions([]);
    if (view === 'movies') {
      const directId = extractYouTubeVideoId(searchInput);
      if (directId) {
        performSearch(searchInput, true);
        return;
      }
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

  // Persist guest playlists helper
  const syncLocalPlaylists = useCallback(
    (nextPlaylists: Playlist[], nextItemsMap: Record<string, PlaylistItem[]>) => {
      saveLocalPlaylists(
        nextPlaylists.map((p) => ({
          ...p,
          items: nextItemsMap[p.id] || [],
        }))
      );
    },
    []
  );

  const ensurePlaylistItemsLoaded = useCallback(
    async (playlistId: string): Promise<PlaylistItem[]> => {
      if (playlistItemsById[playlistId]) return playlistItemsById[playlistId];
      if (!user) {
        const localItems = playlists.find((p) => p.id === playlistId)?.items || [];
        setPlaylistItemsById((prev) => ({ ...prev, [playlistId]: prev[playlistId] || localItems }));
        return localItems;
      }
      try {
        const items = await fetchPlaylistItems(user.uid, playlistId);
        setPlaylistItemsById((prev) => ({ ...prev, [playlistId]: items }));
        return items;
      } catch (err) {
        if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        setPlaylistItemsById((prev) => ({ ...prev, [playlistId]: [] }));
        return [];
      }
    },
    [playlistItemsById, playlists, user, showToast]
  );

  const handleCreatePlaylist = useCallback(
    async (name: string, description: string, customCover = ''): Promise<Playlist | null> => {
      if (user) {
        try {
          const created = await createPlaylistDoc(user.uid, name, description, customCover);
          setPlaylists((prev) => [created, ...prev]);
          setPlaylistItemsById((prev) => ({ ...prev, [created.id]: [] }));
          showToast(`Playlist "${created.name}" criada.`);
          return created;
        } catch (err) {
          showToast(
            isQuotaError(err)
              ? 'Limite diário do banco atingido.'
              : 'Não foi possível criar a playlist agora.'
          );
          return null;
        }
      }
      const now = Date.now();
      const created: Playlist = {
        id: makeSafePlaylistId('local'),
        name: name.trim().slice(0, 80),
        description: description.trim().slice(0, 240),
        coverThumbnail: '',
        customCover: customCover.trim(),
        itemCount: 0,
        createdAtMs: now,
        updatedAtMs: now,
        items: [],
      };
      const nextPlaylists = [created, ...playlists];
      const nextMap = { ...playlistItemsById, [created.id]: [] };
      setPlaylists(nextPlaylists);
      setPlaylistItemsById(nextMap);
      syncLocalPlaylists(nextPlaylists, nextMap);
      showToast(`Playlist "${created.name}" criada.`);
      return created;
    },
    [user, playlists, playlistItemsById, syncLocalPlaylists, showToast]
  );

  const handleUpdatePlaylist = useCallback(
    async (playlistId: string, name: string, description: string, customCover?: string) => {
      const safeName = name.trim().slice(0, 80);
      const safeDesc = description.trim().slice(0, 240);
      const nextPlaylists = playlists.map((p) =>
        p.id === playlistId
          ? {
              ...p,
              name: safeName,
              description: safeDesc,
              ...(typeof customCover === 'string' ? { customCover: customCover.trim() } : {}),
              updatedAtMs: Date.now(),
            }
          : p
      );
      setPlaylists(nextPlaylists);
      setActivePlaylistQueue((prev) =>
        prev && prev.playlistId === playlistId ? { ...prev, playlistName: safeName } : prev
      );
      if (user) {
        try {
          await updatePlaylistMetadataDoc(playlistId, safeName, safeDesc, customCover);
          showToast('Playlist atualizada.');
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      } else {
        syncLocalPlaylists(nextPlaylists, playlistItemsById);
        showToast('Playlist atualizada.');
      }
    },
    [user, playlists, playlistItemsById, syncLocalPlaylists, showToast]
  );

  const handleDeletePlaylist = useCallback(
    async (playlistId: string) => {
      const nextPlaylists = playlists.filter((p) => p.id !== playlistId);
      const nextMap = { ...playlistItemsById };
      delete nextMap[playlistId];
      setPlaylists(nextPlaylists);
      setPlaylistItemsById(nextMap);
      if (activePlaylistQueue?.playlistId === playlistId) {
        setActivePlaylistQueue(null);
      }
      if (user) {
        try {
          await deletePlaylistDoc(user.uid, playlistId);
          showToast('Playlist removida.');
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      } else {
        syncLocalPlaylists(nextPlaylists, nextMap);
        showToast('Playlist removida.');
      }
    },
    [user, playlists, playlistItemsById, activePlaylistQueue, syncLocalPlaylists, showToast]
  );

  const handleAddVideoToPlaylist = useCallback(
    async (playlist: Playlist, video: VideoItem) => {
      const currentItems = playlistItemsById[playlist.id] || [];
      if (currentItems.some((i) => i.videoId === video.videoId)) {
        showToast(`Já está em "${playlist.name}".`);
        return;
      }
      if (user) {
        try {
          const { item, nextCover, nextCount } = await addVideoToPlaylistDoc(
            user.uid,
            playlist,
            video,
            currentItems
          );
          const nextItems = [...currentItems, item];
          setPlaylistItemsById((prev) => ({ ...prev, [playlist.id]: nextItems }));
          setPlaylists((prev) =>
            prev.map((p) =>
              p.id === playlist.id
                ? { ...p, coverThumbnail: nextCover, itemCount: nextCount, updatedAtMs: Date.now() }
                : p
            )
          );
          showToast(`Salvo em "${playlist.name}".`);
        } catch (err) {
          showToast(
            isQuotaError(err)
              ? 'Limite diário do banco atingido.'
              : 'Erro ao salvar vídeo na playlist.'
          );
        }
      } else {
        const maxPos = currentItems.reduce((acc, i) => Math.max(acc, i.position), -1);
        const item: PlaylistItem = {
          id: video.videoId,
          videoId: video.videoId,
          title: video.title.slice(0, 200),
          channelName: video.channelName.slice(0, 120),
          thumbnail: sanitizeThumbnailUrl(video.videoId, video.thumbnail),
          duration: video.duration.slice(0, 20),
          durationSeconds: video.durationSeconds || 0,
          position: maxPos + 1,
          addedAtMs: Date.now(),
        };
        const nextItems = [...currentItems, item];
        const nextMap = { ...playlistItemsById, [playlist.id]: nextItems };
        const nextCover = playlist.coverThumbnail || item.thumbnail;
        const nextPlaylists = playlists.map((p) =>
          p.id === playlist.id
            ? { ...p, coverThumbnail: nextCover, itemCount: nextItems.length, updatedAtMs: Date.now() }
            : p
        );
        setPlaylistItemsById(nextMap);
        setPlaylists(nextPlaylists);
        syncLocalPlaylists(nextPlaylists, nextMap);
        showToast(`Salvo em "${playlist.name}".`);
      }
    },
    [user, playlists, playlistItemsById, syncLocalPlaylists, showToast]
  );

  const handleRemoveVideoFromPlaylist = useCallback(
    async (playlist: Playlist, videoId: string) => {
      const currentItems = playlistItemsById[playlist.id] || [];
      const remaining = currentItems.filter((i) => i.videoId !== videoId);
      const nextCover = remaining[0]?.thumbnail || '';
      const nextMap = { ...playlistItemsById, [playlist.id]: remaining };
      const nextPlaylists = playlists.map((p) =>
        p.id === playlist.id
          ? { ...p, coverThumbnail: nextCover, itemCount: remaining.length, updatedAtMs: Date.now() }
          : p
      );
      setPlaylistItemsById(nextMap);
      setPlaylists(nextPlaylists);
      if (user) {
        try {
          await removeVideoFromPlaylistDoc(playlist.id, videoId, remaining);
          showToast('Vídeo removido da playlist.');
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      } else {
        syncLocalPlaylists(nextPlaylists, nextMap);
        showToast('Vídeo removido da playlist.');
      }
    },
    [user, playlists, playlistItemsById, syncLocalPlaylists, showToast]
  );

  const handleToggleVideoInPlaylist = useCallback(
    async (playlist: Playlist, video: VideoItem, isInside: boolean) => {
      if (isInside) {
        await handleRemoveVideoFromPlaylist(playlist, video.videoId);
      } else {
        await handleAddVideoToPlaylist(playlist, video);
      }
    },
    [handleAddVideoToPlaylist, handleRemoveVideoFromPlaylist]
  );

  const handleCreatePlaylistAndAdd = useCallback(
    async (name: string, description: string, video: VideoItem) => {
      const created = await handleCreatePlaylist(name, description);
      if (created) {
        await handleAddVideoToPlaylist(created, video);
      }
    },
    [handleCreatePlaylist, handleAddVideoToPlaylist]
  );

  const handleAddVideoToPlaylistById = useCallback(
    async (playlist: Playlist, videoId: string): Promise<boolean> => {
      try {
        const res = await fetch(`/api/youtube/video?id=${encodeURIComponent(videoId)}`);
        const data = (await res.json()) as { video?: VideoItem };
        const video: VideoItem = data.video || {
          videoId,
          title: `Vídeo ${videoId}`,
          channelName: 'Canal do YouTube',
          thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          duration: '',
          durationSeconds: 0,
          views: '',
          publishedTime: '',
        };
        await handleAddVideoToPlaylist(playlist, video);
        return true;
      } catch {
        showToast('Não foi possível obter os dados deste vídeo agora.');
        return false;
      }
    },
    [handleAddVideoToPlaylist, showToast]
  );

  const handleMovePlaylistItem = useCallback(
    async (playlist: Playlist, index: number, direction: -1 | 1) => {
      const items = [...(playlistItemsById[playlist.id] || [])];
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= items.length) return;
      const itemA = items[index];
      const itemB = items[targetIndex];
      const updatedA = { ...itemA, position: itemB.position };
      const updatedB = { ...itemB, position: itemA.position };
      items[index] = updatedB;
      items[targetIndex] = updatedA;
      items.sort((a, b) => a.position - b.position);
      const nextMap = { ...playlistItemsById, [playlist.id]: items };
      const nextCover = items[0]?.thumbnail || '';
      const nextPlaylists = playlists.map((p) =>
        p.id === playlist.id ? { ...p, coverThumbnail: nextCover, updatedAtMs: Date.now() } : p
      );
      setPlaylistItemsById(nextMap);
      setPlaylists(nextPlaylists);
      if (user) {
        try {
          await swapPlaylistItemPositionsDoc(playlist.id, itemA, itemB);
        } catch (err) {
          if (isQuotaError(err)) showToast('Limite diário do banco atingido.');
        }
      } else {
        syncLocalPlaylists(nextPlaylists, nextMap);
      }
    },
    [user, playlists, playlistItemsById, syncLocalPlaylists, showToast]
  );

  const handlePlayPlaylist = useCallback(
    (playlist: Playlist, items: PlaylistItem[], startIndex = 0, shuffle = false) => {
      if (items.length === 0) return;
      let ordered: VideoItem[] = items.map((i) => ({
        videoId: i.videoId,
        title: i.title,
        channelName: i.channelName,
        thumbnail: i.thumbnail,
        duration: i.duration,
        durationSeconds: i.durationSeconds,
        views: '',
        publishedTime: '',
      }));
      if (shuffle && ordered.length > 1) {
        for (let i = ordered.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
        }
      }
      const safeStart = Math.max(0, Math.min(ordered.length - 1, startIndex));
      const targetItem = ordered[safeStart];
      setUpNextQueue([]);
      setActivePlaylistQueue({
        playlistId: playlist.id,
        playlistName: playlist.name,
        items: ordered,
        index: safeStart,
      });
      if (currentVideo && targetItem.videoId === currentVideo.videoId) {
        setView('watch');
        setMobileMenuOpen(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        ytPlayerRef.current?.restart();
      } else {
        openVideo(targetItem, 'Música', false);
      }
    },
    [currentVideo, openVideo]
  );

  const handlePlayPlaylistFromHome = useCallback(
    async (playlist: Playlist, shuffle: boolean) => {
      const items = await ensurePlaylistItemsLoaded(playlist.id);
      if (items.length === 0) {
        showToast('Essa playlist ainda está vazia.');
        setView('playlists');
        return;
      }
      handlePlayPlaylist(playlist, items, 0, shuffle);
    },
    [ensurePlaylistItemsLoaded, handlePlayPlaylist, showToast]
  );

  // Up next queue: follows active custom playlist when set, otherwise the explicit forward queue
  const upNextVideos = useMemo(() => {
    if (activePlaylistQueue) {
      return activePlaylistQueue.items.slice(activePlaylistQueue.index + 1);
    }
    return upNextQueue;
  }, [activePlaylistQueue, upNextQueue]);

  const handleNextVideo = useCallback(
    (fromAutoEnd = false) => {
      if (activePlaylistQueue) {
        const nextIdx = activePlaylistQueue.index + 1;
        if (nextIdx < activePlaylistQueue.items.length) {
          const nextItem = activePlaylistQueue.items[nextIdx];
          setActivePlaylistQueue({ ...activePlaylistQueue, index: nextIdx });
          if (currentVideo && nextItem.videoId === currentVideo.videoId) {
            ytPlayerRef.current?.restart();
          } else {
            openVideo(nextItem, 'Música', false, { preserveView: fromAutoEnd });
          }
          return;
        }
        if (repeatPlaylist && activePlaylistQueue.items.length > 0) {
          const firstItem = activePlaylistQueue.items[0];
          setActivePlaylistQueue({ ...activePlaylistQueue, index: 0 });
          if (currentVideo && firstItem.videoId === currentVideo.videoId) {
            ytPlayerRef.current?.restart();
          } else {
            openVideo(firstItem, 'Música', false, { preserveView: fromAutoEnd });
          }
          return;
        }
        if (fromAutoEnd) {
          showToast('Fim da playlist.');
        }
        return;
      }
      if (upNextQueue.length > 0) {
        const [nextItem, ...rest] = upNextQueue;
        setUpNextQueue(rest);
        openVideo(nextItem, 'Música', true, { preserveView: fromAutoEnd });
      } else if (fromAutoEnd) {
        showToast('Fim da fila de reprodução.');
      }
    },
    [activePlaylistQueue, repeatPlaylist, currentVideo, upNextQueue, openVideo, showToast]
  );

  const handlePrevVideo = useCallback(() => {
    if (activePlaylistQueue) {
      const prevIdx = activePlaylistQueue.index - 1;
      if (prevIdx >= 0) {
        const prevItem = activePlaylistQueue.items[prevIdx];
        setActivePlaylistQueue({ ...activePlaylistQueue, index: prevIdx });
        if (currentVideo && prevItem.videoId === currentVideo.videoId) {
          ytPlayerRef.current?.restart();
        } else {
          openVideo(prevItem, 'Música', false);
        }
      }
      return;
    }
    if (playStack.length > 0) {
      const [previous, ...rest] = playStack;
      setPlayStack(rest);
      if (currentVideo && currentVideo.videoId !== previous.videoId) {
        setUpNextQueue((prev) => [
          currentVideo,
          ...prev.filter(
            (v) => v.videoId !== currentVideo.videoId && v.videoId !== previous.videoId
          ),
        ]);
      }
      openVideo(previous, 'Assistidos', false);
    }
  }, [activePlaylistQueue, currentVideo, playStack, openVideo]);

  const handleVideoEnded = useCallback(() => {
    if (!autoPlayEnabled) return;
    handleNextVideo(true);
  }, [autoPlayEnabled, handleNextVideo]);

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: typeof Compass;
    hidden?: boolean;
    desktopOnly?: boolean;
  }> = [
    { id: 'home', label: 'Início', icon: Home },
    { id: 'playlists', label: 'Playlists', icon: ListMusic },
    { id: 'explore', label: 'Explorar', icon: Compass },
    { id: 'movies', label: 'Filmes', icon: Film, desktopOnly: true },
    { id: 'audio', label: 'Locais', icon: Headphones, hidden: !isMobileOS },
    { id: 'watch', label: 'Tocando agora', icon: Play, hidden: !currentVideo, desktopOnly: true },
    { id: 'history', label: 'Histórico', icon: History },
    { id: 'settings', label: 'Ajustes de pulos', icon: SlidersHorizontal, desktopOnly: true },
  ];
  const visibleNavItems = navItems.filter((i) => !i.hidden && !i.desktopOnly);
  const mobileGridClass =
    visibleNavItems.length >= 6
      ? 'grid-cols-6'
      : visibleNavItems.length === 5
        ? 'grid-cols-5'
        : 'grid-cols-4';

  const showingAudioMiniBar =
    isMobileOS && Boolean(activeAudioTrack) && view !== 'audio' && lastActiveMedia === 'audio';
  const showingYouTubeMiniBar =
    Boolean(currentVideo) && view !== 'watch' && !showingAudioMiniBar;
  const hasAnyMiniBar = showingAudioMiniBar || showingYouTubeMiniBar;

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-[#0C0D10] text-[#F4F5F7]">
      {/* Top Bar: pt-safe sits OUTSIDE header content so iPhone notch never overlaps; clean 2-row stack on mobile, single row on sm+ */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0C0D10]/95 pt-safe backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 py-2 sm:h-14 sm:flex-nowrap sm:gap-4 sm:px-4 sm:py-0 lg:gap-6 lg:px-6">
          <div className="order-1 flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedChannel(null);
                setView('home');
              }}
              aria-label="CronosMusic - Início"
              className="flex items-center gap-2 whitespace-nowrap shrink-0 text-[#F4F5F7] transition-opacity hover:opacity-90"
            >
              <CronosLogo className="h-6 w-6 shrink-0 sm:h-7 sm:w-7" />
              <span className="font-display text-sm font-bold tracking-tight sm:text-base">
                CronosMusic
              </span>
            </button>
          </div>

          <form
            ref={searchBoxRef}
            onSubmit={handleSearchSubmit}
            className="relative order-3 flex w-full min-w-0 sm:order-2 sm:flex-1 sm:max-w-xl"
          >
            <div className="relative flex min-w-0 flex-1 items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#666C7A]" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchInput}
                onFocus={() => setSearchFocused(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchFocused(false);
                  }
                }}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder={
                  view === 'movies'
                    ? 'Buscar filme grátis...'
                    : 'Buscar música, artista ou link...'
                }
                className="h-9 w-full min-w-0 rounded-l-lg rounded-r-none border border-r-0 border-white/10 bg-[#13151A] pr-8 pl-9 text-[16px] text-[#F4F5F7] placeholder:text-[13px] placeholder:text-[#666C7A] outline-none transition-colors focus:border-white/25 sm:text-sm sm:placeholder:text-sm"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setSearchSuggestions([]);
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Limpar busca"
                  className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-md text-[#666C7A] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={isSearching}
              aria-label="Buscar"
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-r-lg border border-white/10 bg-[#181B22] px-3.5 text-xs font-medium text-[#F4F5F7] transition-colors hover:bg-[#222631] disabled:opacity-60 whitespace-nowrap"
            >
              Buscar
            </button>

            {searchFocused &&
              (searchSuggestions.length > 0 ||
                (searchInput.trim().length < 2 && searchHistory.length > 0)) && (
                <div className="absolute top-full right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-white/10 bg-[#13151A] py-1 shadow-2xl">
                  {searchSuggestions.length > 0 ? (
                    searchSuggestions.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setSearchFocused(false);
                          if (view === 'movies') {
                            moviesBootedRef.current = true;
                            searchMovies(item);
                          } else {
                            performSearch(item, true);
                          }
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-[#E5E7EB] transition-colors hover:bg-white/[0.06] sm:text-sm"
                      >
                        <Search className="h-3.5 w-3.5 shrink-0 text-[#666C7A]" />
                        <span className="truncate">{item}</span>
                      </button>
                    ))
                  ) : (
                    <>
                      <p className="px-3 pt-1.5 pb-1 text-[10px] font-medium tracking-wide text-[#666C7A] uppercase">
                        Pesquisas recentes
                      </p>
                      {searchHistory.slice(0, 6).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setSearchFocused(false);
                            if (view === 'movies') {
                              moviesBootedRef.current = true;
                              searchMovies(s.query);
                            } else {
                              performSearch(s.query, true);
                            }
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-[#D1D5DB] transition-colors hover:bg-white/[0.06] sm:text-sm"
                        >
                          <History className="h-3.5 w-3.5 shrink-0 text-[#666C7A]" />
                          <span className="truncate">{s.query}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
          </form>

          <div className="order-2 flex items-center gap-1.5 shrink-0 sm:order-3 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedChannel(null);
                setView('settings');
              }}
              aria-label="Ajustes de pulos"
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors lg:hidden ${
                view === 'settings'
                  ? 'bg-[#181B22] text-[#E5484D]'
                  : 'text-[#969BA8] hover:bg-white/8 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
            <PWAInstallButton variant="compact" />
            {user ? (
              <div className="flex items-center gap-2">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Perfil'}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-full object-cover ring-1 ring-white/15 sm:h-8 sm:w-8"
                  />
                ) : (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1E222B] text-xs font-semibold text-white sm:h-8 sm:w-8">
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={authBusy}
                  title="Sair"
                  className="hidden h-8 items-center gap-1.5 rounded-lg bg-[#181B22] px-3 text-xs font-medium text-[#969BA8] transition-colors hover:bg-[#1E222B] hover:text-white sm:inline-flex whitespace-nowrap shrink-0"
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
                className="h-8 rounded-lg bg-[#E5484D] px-2.5 text-xs font-medium text-white transition-colors hover:bg-[#EF5A5F] disabled:opacity-60 sm:px-3.5 whitespace-nowrap shrink-0"
              >
                Entrar
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="flex">
        {/* Sidebar Navigation (Desktop fixed rail + Mobile overlay) */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-12 left-0 z-20 flex' : 'hidden'
          } w-60 shrink-0 flex-col justify-between border-r border-white/8 bg-[#0C0D10] p-4 lg:sticky lg:top-14 lg:flex lg:h-[calc(100vh-3.5rem)]`}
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
                        setSelectedChannel(null);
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
            className="fixed inset-0 top-12 z-10 bg-black/60 lg:hidden"
            aria-hidden="true"
          />
        )}

        {/* Main Content Viewport */}
        <main
          className={`min-w-0 flex-1 overflow-x-clip px-3 py-4 sm:px-6 lg:px-8 lg:py-7 ${
            hasAnyMiniBar ? 'main-pb-mobile-audio' : 'main-pb-mobile'
          }`}
        >
          {selectedChannel ? (
            <ChannelView
              channelName={selectedChannel.name}
              seedVideoId={selectedChannel.videoId}
              onClose={() => setSelectedChannel(null)}
              onPlayVideo={(video, folder, queue) => {
                setActivePlaylistQueue(null);
                if (queue && queue.length > 0) {
                  seedUpNextQueue(video.videoId, queue);
                }
                setSelectedChannel(null);
                openVideo(video, folder || 'Música');
              }}
              onSaveToPlaylist={(video) => setPickerVideo(video)}
              watchHistory={watchHistory}
            />
          ) : (
            <>
              {view === 'home' && (
            <HomeView
              musicPrefs={musicPrefs}
              playlists={playlists}
              playlistItems={allPlaylistItems}
              watchHistory={watchHistory}
              searchHistory={searchHistory}
              recommendations={homeRecs}
              activeTasteKey={activeTasteChip?.key || ''}
              isLoadingRecommendations={isLoadingHomeRecs}
              recommendationsError={homeRecsError}
              isMobileOS={isMobileOS}
              activeVideoId={currentVideo?.videoId}
              onSaveMusicPrefs={handleSaveMusicPrefs}
              onSelectTasteChip={(chip) => {
                homeRecsRotationRef.current = 0;
                fetchHomeRecommendations(chip, undefined, undefined, undefined, 0);
              }}
              onRefreshRecommendations={() => {
                if (activeTasteChip) {
                  homeRecsRotationRef.current += 1;
                  fetchHomeRecommendations(
                    activeTasteChip,
                    undefined,
                    undefined,
                    undefined,
                    homeRecsRotationRef.current
                  );
                }
              }}
              onPlayVideo={(video, folder) => {
                setActivePlaylistQueue(null);
                const inHomeRecs = homeRecs.some((r) => r.videoId === video.videoId);
                if (inHomeRecs) {
                  seedUpNextQueue(video.videoId, homeRecs);
                } else {
                  const historyVideos: VideoItem[] = watchHistory.map((w) => ({
                    videoId: w.videoId,
                    title: w.title,
                    channelName: w.channelName,
                    thumbnail: w.thumbnail,
                    duration: w.duration,
                    durationSeconds: w.durationSeconds,
                    views: '',
                    publishedTime: '',
                  }));
                  seedUpNextQueue(video.videoId, historyVideos, homeRecs);
                }
                openVideo(video, folder || 'Música');
              }}
              onSaveToPlaylist={(video) => setPickerVideo(video)}
              onOpenPlaylists={() => setView('playlists')}
              onPlayPlaylist={handlePlayPlaylistFromHome}
              onCreatePlaylistQuick={() => setView('playlists')}
              onOpenChannel={(name, videoId) => setSelectedChannel({ name, videoId })}
              onNavigate={(target) => setView(target)}
            />
          )}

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
                      className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-[32px] ${
                        isActive
                          ? 'bg-[#F4F5F7] text-[#0C0D10]'
                          : 'bg-[#181B22] text-[#969BA8] hover:bg-[#222631] hover:text-white'
                      }`}
                    >
                      {topic}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setView('movies')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-white/10 bg-transparent px-3.5 py-1.5 text-xs font-medium text-[#D1D5DB] transition-colors hover:bg-[#181B22] hover:text-white whitespace-nowrap shrink-0 sm:min-h-[32px]"
                >
                  <Film className="h-3.5 w-3.5" />
                  Filmes grátis
                </button>
              </div>

              {/* YouTube Search Filters */}
              <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-1">
                <span className="mr-1 shrink-0 text-[11px] font-medium text-[#666C7A]">
                  Ordenar/Filtrar:
                </span>
                {SEARCH_FILTERS.map((f) => {
                  const active = searchFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setSearchFilter(f.id);
                        if (activeQuery) {
                          performSearch(activeQuery, false, f.id);
                        }
                      }}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-[#E5484D]/50 bg-[#E5484D]/15 text-[#F4F5F7]'
                          : 'border-white/8 bg-[#13151A] text-[#969BA8] hover:border-white/20 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>

              {/* Section Header */}
              <div className="mt-4 flex items-baseline justify-between gap-4 border-b border-white/8 pb-3">
                <h1 className="font-display text-lg font-semibold text-[#F4F5F7] truncate">
                  {activeQuery ? `Resultados para "${activeQuery}"` : 'Explorar músicas e vídeos'}
                </h1>
                {!isSearching && searchResults.length > 0 && (
                  <span className="shrink-0 font-mono text-xs text-[#666C7A] tabular-nums">
                    {searchResults.length} resultados
                  </span>
                )}
              </div>

              {/* Error State */}
              {searchError && (
                <div className="mt-8 rounded-lg border border-white/10 bg-[#13151A] p-6 text-center">
                  <p className="text-sm text-[#D1D5DB]">{searchError}</p>
                  <button
                    type="button"
                    onClick={() => performSearch(activeQuery || 'MPB músicas brasileiras', false)}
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
                <>
                  <div className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {searchResults.map((video) => (
                      <VideoCard
                        key={video.videoId}
                        video={video}
                        onSelect={(selected) => {
                          setActivePlaylistQueue(null);
                          seedUpNextQueue(selected.videoId, searchResults);
                          openVideo(selected);
                        }}
                        onSaveToPlaylist={(selected) => setPickerVideo(selected)}
                        onOpenChannel={(name, videoId) => setSelectedChannel({ name, videoId })}
                      />
                    ))}
                  </div>

                  {searchNextToken && (
                    <div className="mt-8 flex justify-center">
                      <button
                        type="button"
                        onClick={loadMoreSearchResults}
                        disabled={isLoadingMoreSearch}
                        className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-[#181B22] px-5 text-xs font-semibold text-[#F4F5F7] transition-colors hover:bg-[#222631] disabled:opacity-60"
                      >
                        {isLoadingMoreSearch && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {isLoadingMoreSearch
                          ? 'Carregando mais resultados...'
                          : 'Carregar mais resultados'}
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Empty Search State */}
              {!isSearching && !searchError && searchResults.length === 0 && (
                <div className="mt-16 text-center">
                  <Search className="mx-auto h-8 w-8 text-[#666C7A]" />
                  <p className="mt-3 text-sm font-medium text-[#D1D5DB]">
                    {activeQuery
                      ? 'Nenhum resultado encontrado'
                      : 'Busque uma música, artista, vídeo ou cole um link'}
                  </p>
                  <p className="mt-1 text-xs text-[#666C7A]">
                    {activeQuery
                      ? 'Tente outro termo, mude o filtro acima ou cole o link do YouTube.'
                      : 'Sua música atual continua tocando enquanto você pesquisa ou troca de faixa.'}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Persistent YouTube Player: stays mounted across ALL views so music never stops when navigating */}
          {currentVideo && (
            <div className={view === 'watch' ? 'mx-auto w-full max-w-[1440px]' : ''}>
              <div
                className={
                  view === 'watch'
                    ? `grid gap-8 ${
                        theaterMode ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-[1fr_360px]'
                      }`
                    : ''
                }
              >
                <div className={view === 'watch' ? 'min-w-0' : ''}>
                  <YouTubePlayer
                    ref={ytPlayerRef}
                    video={currentVideo}
                    sponsorSegments={sponsorSegments}
                    customSegments={customSegments}
                    loadingSegments={loadingSegments}
                    preferences={preferences}
                    historyEntry={currentHistoryEntry}
                    theaterMode={theaterMode}
                    minimized={view !== 'watch'}
                    hideMiniBar={showingAudioMiniBar}
                    onOpenChannel={(name: string, videoId?: string) => setSelectedChannel({ name, videoId })}
                    onExpand={() => {
                      setView('watch');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    onClose={handleCloseYouTube}
                    mediaSessionActive={lastActiveMedia === 'youtube'}
                    onPlaybackStart={handlePauseLocalAudio}
                    onOpenLocalAudio={isMobileOS ? () => setView('audio') : undefined}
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
                    onNextVideo={() => handleNextVideo(false)}
                    onPrevVideo={handlePrevVideo}
                    autoPlayEnabled={autoPlayEnabled}
                    onToggleAutoPlay={handleToggleAutoPlay}
                    hasNext={
                      activePlaylistQueue
                        ? activePlaylistQueue.index < activePlaylistQueue.items.length - 1 ||
                          (repeatPlaylist && activePlaylistQueue.items.length > 0)
                        : upNextVideos.length > 0
                    }
                    hasPrev={
                      activePlaylistQueue
                        ? activePlaylistQueue.index > 0
                        : playStack.length > 0
                    }
                    onSaveToPlaylist={() => setPickerVideo(currentVideo)}
                    activePlaylistInfo={
                      activePlaylistQueue
                        ? {
                            name: activePlaylistQueue.playlistName,
                            index: activePlaylistQueue.index,
                            total: activePlaylistQueue.items.length,
                            repeatPlaylist,
                            onToggleRepeatPlaylist: () => setRepeatPlaylist((v) => !v),
                            onExit: () => setActivePlaylistQueue(null),
                          }
                        : undefined
                    }
                  />
                </div>

                {/* Up Next Queue (Watch view only) */}
                {view === 'watch' && upNextVideos.length > 0 && (
                  <aside className="min-w-0">
                    <h2 className="mb-3 font-display text-sm font-semibold text-[#F4F5F7]">
                      {activePlaylistQueue ? `Na playlist · ${activePlaylistQueue.playlistName}` : 'A seguir'}
                    </h2>
                    <div
                      className={
                        theaterMode
                          ? 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'
                          : 'flex flex-col gap-1'
                      }
                    >
                      {upNextVideos.map((v) => (
                        <VideoCard
                          key={v.videoId}
                          video={v}
                          onSelect={(selected) => {
                            if (activePlaylistQueue) {
                              const idx = activePlaylistQueue.items.findIndex(
                                (item) => item.videoId === selected.videoId
                              );
                              if (idx >= 0) {
                                setActivePlaylistQueue({ ...activePlaylistQueue, index: idx });
                              }
                            } else {
                              seedUpNextQueue(selected.videoId, upNextQueue);
                            }
                            openVideo(selected, 'Assistidos', !activePlaylistQueue);
                          }}
                          onOpenChannel={(name, videoId) => setSelectedChannel({ name, videoId })}
                          compact
                        />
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
              isLoadingMore={isLoadingMoreMovies}
              hasMore={Boolean(movieNextToken)}
              error={movieError}
              onSearch={searchMovies}
              onLoadMore={loadMoreMovies}
              onSelectMovie={(video) => {
                setActivePlaylistQueue(null);
                seedUpNextQueue(video.videoId, movies);
                openVideo(video, 'Filmes');
              }}
              onSaveToPlaylist={(video) => setPickerVideo(video)}
            />
          )}

          {isMobileOS && view === 'audio' && (
            <AudioPlayerView
              localTracks={localTracks}
              activeTrack={activeAudioTrack}
              isPlaying={isAudioPlaying}
              currentTime={audioCurrentTime}
              duration={audioDuration}
              playbackRate={audioPlaybackRate}
              hasPrev={activeAudioIndex > 0}
              hasNext={activeAudioIndex >= 0 && activeAudioIndex < audioQueue.length - 1}
              onPlayTrack={handlePlayAudioTrack}
              onTogglePlay={handleToggleAudioPlay}
              onSeekBy={handleSeekAudioBy}
              onSeekTo={handleSeekAudioTo}
              onPrevTrack={handlePrevAudioTrack}
              onNextTrack={handleNextAudioTrack}
              onChangeRate={handleChangeAudioRate}
              onAddLocalFiles={handleAddLocalFiles}
              onRemoveLocalTrack={handleRemoveLocalTrack}
            />
          )}

          {view === 'playlists' && (
            <PlaylistsView
              playlists={playlists}
              playlistItemsById={playlistItemsById}
              isSignedIn={Boolean(user)}
              onEnsureItemsLoaded={ensurePlaylistItemsLoaded}
              onCreatePlaylist={handleCreatePlaylist}
              onUpdatePlaylist={handleUpdatePlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onAddVideoById={handleAddVideoToPlaylistById}
              onRemoveVideo={handleRemoveVideoFromPlaylist}
              onMoveItem={handleMovePlaylistItem}
              onPlayPlaylist={handlePlayPlaylist}
              onSignIn={handleSignIn}
            />
          )}

          {view === 'history' && (
            <HistoryView
              watchHistory={watchHistory}
              searchHistory={searchHistory}
              isSignedIn={Boolean(user)}
              onPlayVideo={(item) => {
                setActivePlaylistQueue(null);
                const historyVideos: VideoItem[] = watchHistory.map((w) => ({
                  videoId: w.videoId,
                  title: w.title,
                  channelName: w.channelName,
                  thumbnail: w.thumbnail,
                  duration: w.duration,
                  durationSeconds: w.durationSeconds,
                  views: '',
                  publishedTime: '',
                }));
                seedUpNextQueue(item.videoId, historyVideos);
                openVideo({
                  videoId: item.videoId,
                  title: item.title,
                  channelName: item.channelName,
                  thumbnail: item.thumbnail,
                  duration: item.duration,
                  durationSeconds: item.durationSeconds,
                  views: '',
                  publishedTime: '',
                });
              }}
              onRunSearch={(q) => performSearch(q, true)}
              onUpdateWatchEntry={handleUpdateWatchEntry}
              onDeleteWatchEntry={handleDeleteWatchEntry}
              onClearWatchHistory={handleClearWatchHistory}
              onTogglePinSearch={handleTogglePinSearch}
              onDeleteSearchEntry={handleDeleteSearchEntry}
              onClearSearchHistory={handleClearSearchHistory}
              onSignIn={handleSignIn}
              onOpenPlaylists={() => setView('playlists')}
              playlistCount={playlists.length}
              onSaveToPlaylist={(video) => setPickerVideo(video)}
            />
          )}

          {view === 'settings' && (
            <SettingsView preferences={preferences} onUpdate={handleUpdatePreferences} />
          )}
            </>
          )}
        </main>
      </div>

      {/* Persistent native HTML5 <audio> for lock-screen playback (no display:none so iOS WebKit keeps session active) */}
      {isMobileOS && (
        <audio
          ref={audioRef}
          playsInline
          preload="auto"
          onPlay={() => {
            ytPlayerRef.current?.pause();
            setLastActiveMedia('audio');
            setIsAudioPlaying(true);
          }}
          onPause={() => setIsAudioPlaying(false)}
          onTimeUpdate={(e) => setAudioCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) {
              setAudioDuration(e.currentTarget.duration);
            }
          }}
          onDurationChange={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) {
              setAudioDuration(e.currentTarget.duration);
            }
          }}
          onError={() => {
            setIsAudioPlaying(false);
            showToast('Não foi possível reproduzir este arquivo de áudio neste aparelho.');
          }}
          onEnded={handleNextAudioTrack}
          aria-hidden="true"
        />
      )}

      {/* Persistent Mini Audio Bar above Mobile Tab Bar when playing outside Áudio view */}
      {showingAudioMiniBar && activeAudioTrack && (
        <div
          className="mini-player-pos fixed right-2 left-2 z-40 flex items-center gap-2.5 rounded-xl border border-white/12 bg-[#14171E]/95 p-2 shadow-2xl backdrop-blur-md lg:hidden"
        >
          <button
            type="button"
            onClick={() => {
              setView('audio');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <img
              src={activeAudioTrack.artwork || '/pwa-512x512.png'}
              alt=""
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-md object-cover bg-[#181B22]"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-[#F4F5F7]">
                {activeAudioTrack.title}
              </p>
              <p className="truncate text-[10px] text-[#969BA8]">{activeAudioTrack.artist}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={handleToggleAudioPlay}
            aria-label={isAudioPlaying ? 'Pausar áudio' : 'Reproduzir áudio'}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F4F5F7] text-[#0C0D10]"
          >
            {isAudioPlaying ? (
              <Pause className="h-4 w-4" fill="currentColor" />
            ) : (
              <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            onClick={handleCloseAudioBar}
            aria-label="Fechar player de áudio"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#969BA8] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Mobile Bottom Tab Bar (Thumb-zone navigation for standalone/mobile app) */}
      <nav
        aria-label="Navegação móvel"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-white/8 bg-[#0C0D10]/95 pb-safe backdrop-blur-md lg:hidden"
      >
        <div className={`grid h-14 items-center ${mobileGridClass}`}>
          {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              const shortLabel = item.id === 'settings' ? 'Ajustes' : item.id === 'watch' ? 'Player' : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedChannel(null);
                    setView(item.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 transition-colors ${
                    active ? 'text-[#E5484D]' : 'text-[#969BA8] hover:text-white'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="max-w-full truncate text-[10px] font-medium leading-tight tracking-tight">
                    {shortLabel}
                  </span>
                </button>
              );
            })}
        </div>
      </nav>

      {/* Quick Save-to-Playlist Modal */}
      <PlaylistPickerModal
        video={pickerVideo}
        playlists={playlists}
        playlistItemsById={playlistItemsById}
        onEnsureItemsLoaded={ensurePlaylistItemsLoaded}
        onToggleVideo={handleToggleVideoInPlaylist}
        onCreateAndAdd={handleCreatePlaylistAndAdd}
        onClose={() => setPickerVideo(null)}
      />

      {/* Offline Connectivity Notice */}
      <OfflineBanner />

      {/* Transient Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-3 left-3 z-50 rounded-lg border border-white/12 bg-[#181B22] px-4 py-2.5 text-center text-xs font-medium text-[#F4F5F7] shadow-xl sm:left-auto sm:right-5 sm:max-w-sm sm:text-left ${
            hasAnyMiniBar ? 'toast-pos-mini' : 'toast-pos'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}