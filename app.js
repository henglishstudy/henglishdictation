
    (function () {
      'use strict';

      /* =========================================
         01. APPLICATION CONFIGURATION
      ========================================= */
      const APP_CONFIG = {
        APP_NAME: 'HENGLISH DICTATION',
        DEFAULT_AUTO_NEXT_DELAY: 2000,
        SPACED_INTERVALS_MS: {
          wrong: 10 * 60 * 1000,
          streak1: 1 * 24 * 60 * 60 * 1000,
          streak2: 3 * 24 * 60 * 60 * 1000,
          streak3: 7 * 24 * 60 * 60 * 1000,
          streak4: 14 * 24 * 60 * 60 * 1000,
          mastered: 30 * 24 * 60 * 60 * 1000
        }
      };

      const STORAGE_KEYS = {
        SETTINGS: 'dictation_settings_v1',
        PROGRESS: 'dictation_progress_v1',
        HISTORY: 'dictation_history_v1',
        MISTAKES: 'dictation_mistakes_v1',
        VOCABULARY: 'dictation_vocab_v1',
        BOOKMARKS: 'dictation_bookmarks_v1',
        REVIEW: 'dictation_review_v1',
        SESSION: 'dictation_session_v1',
        NOTES: 'dictation_notes_v1',
        SHEET_CACHE: 'dictation_sheet_cache_v1',
        SYNC_META: 'dictation_sync_meta_v1'
      };

      const DEFAULT_SHORTCUTS = {
        playAudio: 'Control',
        checkAnswer: 'Enter',
        revealAnswer: 'Alt',
        retrySentence: 'Escape',
        nextSentence: 'Shift+ArrowRight',
        prevSentence: 'Shift+ArrowLeft',
        hint: 'Alt+h',
        slowAudio: 'Alt+s',
        toggleAutoNext: 'Alt+n',
        toggleTranslation: 'Alt+m',
        toggleBookmark: 'Alt+b',
        togglePause: 'Alt+p',
        toggleFocus: 'Alt+f'
      };

      const DEFAULT_SETTINGS = {
        difficulty: 'advanced',
        autoNext: false,
        autoNextDelay: 2000,
        autoPlay: true,
        autoPlayCount: 1, // 1, 2, 3, or 0 for continuous loop
        unlimitedReplay: true,
        showTranslation: false,
        highlightVocabulary: true,
        revealAfterWrong: false,
        ignoreCase: true,
        strictMode: false,
        liveFeedback: false,
        allowPaste: true,
        autoSave: true,
        showShortcuts: true,
        dailyGoal: 20,
        theme: 'light',
        sidebarCollapsed: false,
        voiceURI: '',
        rate: 1.0,
        pitch: 1.0,
        repeatDelayMs: 650,
        shortcuts: Object.assign({}, DEFAULT_SHORTCUTS)
      };

      /* =========================================
         02. GLOBAL APPLICATION STATE
      ========================================= */
      const AppState = {
        data: {
          courses: [],
          totalCourses: 0,
          totalLessons: 0,
          totalSentences: 0,
          source: 'loading', // 'gas' | 'github' | 'cache' | 'preview' | 'error'
          error: null,
          lastSyncAt: null
        },
        sentenceIndexMap: new Map(), // sentenceId -> { sentence, lesson, course, index }
        currentView: 'home', // home, courses, course-detail, custom-practice, dictation, results, review, vocabulary, flashcards, statistics, settings
        currentCourse: null,
        currentLesson: null,
        courseFilter: 'all',
        courseSort: 'sheet',
        courseSearch: '',
        lessonSearch: '',
        vocabTab: 'my', // 'my' | 'all'
        vocabFilter: 'all',
        vocabCourseFilter: 'all',
        vocabSearch: '',
        flashcardIndex: 0,
        flashcardFlipped: false,
        customPracticeConfig: {
          courseId: 'all',
          source: 'unlearned', // 'unlearned' | 'mistakes' | 'due' | 'bookmarks' | 'all'
          count: 15,
          shuffle: true
        },
        focusMode: false,
        session: {
          mode: 'lesson',
          title: '',
          subtitle: '',
          courseId: null,
          lessonId: null,
          sentenceIndex: 0,
          sentences: [],
          answers: {},          // sentenceId -> current mode raw string
          rawAnswersByMode: {}, // sentenceId -> { [diff]: rawString }
          checked: {},          // sentenceId -> { result, accuracy, firstAccuracy, revealed, everRevealed, hintsUsed, replayCount, typed, reviewedInSession }
          slotReveals: {},      // sentenceId -> { wordIdx -> revealLevel (0..4) }
          undoStack: {},        // sentenceId -> string[]
          redoStack: {},        // sentenceId -> string[]
          startedAt: null,
          elapsedTime: 0,
          lastRecordedTime: 0,
          isPaused: false,
          isCompleted: false
        },
        audio: {
          voices: [],
          voiceURI: '',
          rate: 1.0,
          isPlaying: false,
          status: 'ready', // 'ready' | 'playing' | 'paused'
          lastRateUsed: 1.0,
          playToken: 0,
          loopTimer: null,
          remainingRepeats: 0
        },
        settings: Object.assign({}, DEFAULT_SETTINGS),
        progress: {},   // sentenceId -> record
        history: [],    // [{ date: 'YYYY-MM-DD', sentences: n, practicedIds: string[], totalAccuracy: n, accuracyCount: n, timeSec: n }]
        mistakes: {},   // sentenceId -> { count, wrongWords: { word: count }, lastAt }
        vocabulary: {}, // key -> { id, phrase, sentenceId, english, vietnamese, courseId, courseName, lessonName, mastered, savedAt }
        bookmarks: {},  // sentenceId -> savedAt
        review: {},     // sentenceId -> { streak, nextReviewAt, lastReviewedAt }
        notes: {},      // sentenceId -> string
        ui: {
          searchQuery: '',
          activeSlotIndex: 0,
          autoNextTimer: null,
          noteOpenFor: null,
          importMode: 'merge', // 'merge' | 'overwrite'
          isComposing: false,
          activeInputEl: null,
          pendingReviewConfirm: false
        }
      };

      /* =========================================
         UTILITY HELPERS
      ========================================= */
      function escapeHtml(str) {
        return String(str == null ? '' : str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function todayISO() {
        const d = new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
      }

      function formatDuration(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        const m = Math.floor(s / 60);
        const r = s % 60;
        return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
      }

      function formatHoursMinutes(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        if (h === 0) return m + 'm';
        return h + 'h ' + m + 'm';
      }

      function extractEnglishVocab(phrase) {
        const raw = String(phrase || '').trim();
        if (!raw) return '';
        const colonIdx = raw.indexOf(':');
        return (colonIdx !== -1 ? raw.slice(0, colonIdx) : raw).trim();
      }

      function splitVocabGloss(phrase) {
        const raw = String(phrase || '').trim();
        if (!raw) return { en: '', vi: '' };
        const colonIdx = raw.indexOf(':');
        if (colonIdx === -1) return { en: raw, vi: '' };
        return {
          en: raw.slice(0, colonIdx).trim(),
          vi: raw.slice(colonIdx + 1).trim()
        };
      }

      function hashString(str) {
        let h = 2166136261;
        const s = String(str || '');
        for (let i = 0; i < s.length; i++) {
          h ^= s.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return h >>> 0;
      }

      function extractCourseLevel(name) {
        const m = String(name || '').match(/\b(A1|A2|B1|B2|C1|C2)\b/i);
        return m ? m[1].toUpperCase() : '';
      }

      let _measureCtx = null;
      function measureWordWidth(text, targetWord) {
        if (!_measureCtx) {
          try {
            const c = document.createElement('canvas');
            _measureCtx = c.getContext('2d');
          } catch (e) {
            _measureCtx = null;
          }
        }
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const fontSize = Math.min(32, Math.max(20, Math.round(vw * 0.025)));
        const sample = (String(text || '').length >= String(targetWord || '').length ? text : targetWord) || '';
        const refText = sample.length < 2 ? 'mm' : sample;
        if (_measureCtx) {
          _measureCtx.font = '400 ' + fontSize + 'px Inter, system-ui, sans-serif';
          const px = Math.ceil(_measureCtx.measureText(refText).width) + 14;
          return Math.min(280, Math.max(22, px));
        }
        return Math.min(260, Math.max(22, refText.length * 14));
      }

      function normalizeImageUrl(rawUrl) {
        const u = String(rawUrl || '').trim();
        if (!u) return '';
        if (u.indexOf('data:image/') === 0) return u;
        const driveFileMatch = u.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
        if (driveFileMatch && driveFileMatch[1]) {
          return 'https://drive.google.com/thumbnail?id=' + driveFileMatch[1] + '&sz=w1000';
        }
        const driveIdMatch = u.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?[^#]*[?&]id=([a-zA-Z0-9_-]+)/);
        if (driveIdMatch && driveIdMatch[1]) {
          return 'https://drive.google.com/thumbnail?id=' + driveIdMatch[1] + '&sz=w1000';
        }
        if (/^https?:\/\//i.test(u)) return u;
        return '';
      }

      const SVG_ICON_PATHS = {
        'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
        'headphones': '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
        'search': '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
        'flame': '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
        'moon': '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
        'sun': '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
        'settings': '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
        'home': '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
        'book-open': '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
        'play-circle': '<circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/>',
        'play': '<polygon points="6 3 20 12 6 21 6 3"/>',
        'pause': '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
        'square': '<rect width="14" height="14" x="5" y="5" rx="2"/>',
        'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
        'bookmark': '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
        'bookmark-check': '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z"/><path d="m9 10 2 2 4-4"/>',
        'bookmark-x': '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z"/><path d="m14.5 7.5-5 5"/><path d="m9.5 7.5 5 5"/>',
        'sparkles': '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
        'bar-chart-3': '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
        'sliders-horizontal': '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
        'x': '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
        'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
        'arrow-up-right': '<path d="M7 7h10v10"/><path d="M7 17 17 7"/>',
        'list': '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>',
        'clock': '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
        'keyboard': '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01"/><path d="M10 8h.01"/><path d="M14 8h.01"/><path d="M18 8h.01"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/><path d="M7 16h10"/>',
        'maximize-2': '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
        'minimize-2': '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
        'volume-2': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
        'eye': '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
        'eye-off': '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
        'languages': '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
        'lightbulb': '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
        'plus': '<path d="M5 12h14"/><path d="M12 5v14"/>',
        'check': '<path d="M20 6 9 17l-5-5"/>',
        'check-circle-2': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
        'alert-circle': '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
        'alert-triangle': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
        'trash-2': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
        'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
        'upload': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
        'refresh-cw': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
        'inbox': '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
        'compass': '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
        'layers': '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
        'sticky-note': '<path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/>',
        'target': '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
        'check-square': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>'
      };

      function renderSvgIcon(name, opts) {
        const o = opts || {};
        const w = o.width || 19;
        const h = o.height || 19;
        const cls = 'svg-icon' + (o.className ? ' ' + o.className : '');
        const style = o.style ? ' style="' + escapeHtml(o.style) + '"' : '';
        const paths = SVG_ICON_PATHS[name] || SVG_ICON_PATHS['headphones'];
        return '<svg class="' + escapeHtml(cls) + '" width="' + w + '" height="' + h + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + style + '>' + paths + '</svg>';
      }

      function refreshIcons() {
        document.querySelectorAll('[data-icon]').forEach(function (el) {
          const name = el.getAttribute('data-icon');
          if (!name) return;
          el.innerHTML = renderSvgIcon(name);
        });
      }

      function showToast(title, message, type) {
        const stack = document.getElementById('toast-stack');
        if (!stack) return;
        const el = document.createElement('div');
        el.className = 'toast';
        const iconName = type === 'error' ? 'alert-circle' : type === 'warning' ? 'alert-triangle' : 'check-circle-2';
        const iconColor = type === 'error' ? 'var(--bad)' : type === 'warning' ? 'var(--warning)' : 'var(--p)';
        el.innerHTML =
          '<span style="color:' + iconColor + ';flex-shrink:0;margin-top:2px;display:inline-flex">' + renderSvgIcon(iconName, { width: 18, height: 18 }) + '</span>' +
          '<div style="flex:1;min-width:0">' +
            '<div style="font-weight:600;font-size:13px">' + escapeHtml(title) + '</div>' +
            (message ? '<div style="font-size:12px;color:var(--muted);margin-top:2px">' + escapeHtml(message) + '</div>' : '') +
          '</div>';
        stack.appendChild(el);
        setTimeout(function () {
          if (el.parentNode) el.parentNode.removeChild(el);
        }, 3200);
      }

      function showConfirm(title, message, onConfirm, confirmLabel) {
        const modal = document.getElementById('confirm-modal');
        document.getElementById('confirm-title').textContent = title;
        document.getElementById('confirm-message').textContent = message;
        const okBtn = document.getElementById('confirm-ok');
        okBtn.textContent = confirmLabel || 'Xác nhận';
        modal.classList.remove('hidden');

        function cleanup() {
          modal.classList.add('hidden');
          okBtn.onclick = null;
        }
        okBtn.onclick = function () {
          cleanup();
          if (typeof onConfirm === 'function') onConfirm();
        };
        document.getElementById('confirm-cancel').onclick = cleanup;
        document.getElementById('confirm-close').onclick = cleanup;
      }

      function findSentenceMeta(sentenceId) {
        if (!sentenceId) return null;
        if (AppState.sentenceIndexMap && AppState.sentenceIndexMap.has(sentenceId)) {
          return AppState.sentenceIndexMap.get(sentenceId);
        }
        return null;
      }

      /* =========================================
         03. STORAGE SERVICE
      ========================================= */
      let _sessionSaveTimer = null;
      let _storageWarned = false;

      const StorageService = {
        read(key, fallback) {
          try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            return JSON.parse(raw);
          } catch (e) {
            return fallback;
          }
        },
        write(key, value) {
          try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
          } catch (e) {
            if (!_storageWarned) {
              _storageWarned = true;
              showToast('Bộ nhớ trình duyệt đầy', 'Không thể lưu dữ liệu cục bộ. Hãy xuất file sao lưu JSON.', 'warning');
            }
            return false;
          }
        },
        loadAll() {
          const savedSettings = this.read(STORAGE_KEYS.SETTINGS, {});
          AppState.settings = Object.assign({}, DEFAULT_SETTINGS, savedSettings);
          AppState.settings.shortcuts = Object.assign({}, DEFAULT_SHORTCUTS, savedSettings.shortcuts || {});
          AppState.progress = this.read(STORAGE_KEYS.PROGRESS, {});
          AppState.history = this.read(STORAGE_KEYS.HISTORY, []);
          AppState.mistakes = this.read(STORAGE_KEYS.MISTAKES, {});
          AppState.vocabulary = this.read(STORAGE_KEYS.VOCABULARY, {});
          AppState.bookmarks = this.read(STORAGE_KEYS.BOOKMARKS, {});
          AppState.review = this.read(STORAGE_KEYS.REVIEW, {});
          AppState.notes = this.read(STORAGE_KEYS.NOTES, {});
          const syncMeta = this.read(STORAGE_KEYS.SYNC_META, null);
          if (syncMeta && syncMeta.lastSyncAt) {
            AppState.data.lastSyncAt = syncMeta.lastSyncAt;
          }
        },
        saveSettings() {
          this.write(STORAGE_KEYS.SETTINGS, AppState.settings);
        },
        saveProgress() {
          if (AppState.settings.autoSave) {
            this.write(STORAGE_KEYS.PROGRESS, AppState.progress);
          }
        },
        saveHistory() {
          this.write(STORAGE_KEYS.HISTORY, AppState.history);
        },
        saveMistakes() {
          this.write(STORAGE_KEYS.MISTAKES, AppState.mistakes);
        },
        saveVocabulary() {
          this.write(STORAGE_KEYS.VOCABULARY, AppState.vocabulary);
        },
        saveBookmarks() {
          this.write(STORAGE_KEYS.BOOKMARKS, AppState.bookmarks);
        },
        saveReview() {
          this.write(STORAGE_KEYS.REVIEW, AppState.review);
        },
        saveNotes() {
          this.write(STORAGE_KEYS.NOTES, AppState.notes);
        },
        saveSyncMeta() {
          this.write(STORAGE_KEYS.SYNC_META, { lastSyncAt: AppState.data.lastSyncAt });
        },
        scheduleSaveActiveSession() {
          if (!AppState.settings.autoSave) return;
          clearTimeout(_sessionSaveTimer);
          _sessionSaveTimer = setTimeout(function () {
            StorageService.saveActiveSession();
          }, 350);
        },
        flushSaveActiveSession() {
          clearTimeout(_sessionSaveTimer);
          _sessionSaveTimer = null;
          this.saveActiveSession();
        },
        saveActiveSession() {
          if (!AppState.settings.autoSave) return;
          if (!AppState.session.sentences || AppState.session.sentences.length === 0) return;
          const payload = {
            mode: AppState.session.mode,
            title: AppState.session.title,
            subtitle: AppState.session.subtitle,
            courseId: AppState.session.courseId,
            lessonId: AppState.session.lessonId,
            sentenceIndex: AppState.session.sentenceIndex,
            sentenceIds: AppState.session.sentences.map(function (s) { return s.id; }),
            answers: AppState.session.answers,
            rawAnswersByMode: AppState.session.rawAnswersByMode,
            checked: AppState.session.checked,
            slotReveals: AppState.session.slotReveals,
            elapsedTime: AppState.session.elapsedTime,
            isCompleted: AppState.session.isCompleted,
            savedAt: Date.now()
          };
          this.write(STORAGE_KEYS.SESSION, payload);
        },
        loadSavedSession() {
          return this.read(STORAGE_KEYS.SESSION, null);
        },
        clearSavedSession() {
          clearTimeout(_sessionSaveTimer);
          _sessionSaveTimer = null;
          try { localStorage.removeItem(STORAGE_KEYS.SESSION); } catch (e) {}
        },
        exportAllJSON() {
          return JSON.stringify({
            exportedAt: new Date().toISOString(),
            app: APP_CONFIG.APP_NAME,
            version: 2,
            settings: AppState.settings,
            progress: AppState.progress,
            history: AppState.history,
            mistakes: AppState.mistakes,
            vocabulary: AppState.vocabulary,
            bookmarks: AppState.bookmarks,
            review: AppState.review,
            notes: AppState.notes
          }, null, 2);
        },
        importAllJSON(jsonString, mode) {
          const parsed = JSON.parse(jsonString);
          if (!parsed || typeof parsed !== 'object') {
            throw new Error('Dữ liệu JSON không hợp lệ.');
          }
          const isMerge = mode === 'merge';
          if (!isMerge) {
            if (parsed.settings) AppState.settings = Object.assign({}, DEFAULT_SETTINGS, parsed.settings);
            AppState.settings.shortcuts = Object.assign({}, DEFAULT_SHORTCUTS, (parsed.settings && parsed.settings.shortcuts) || {});
            AppState.progress = parsed.progress || {};
            AppState.history = Array.isArray(parsed.history) ? parsed.history : [];
            AppState.mistakes = parsed.mistakes || {};
            AppState.vocabulary = parsed.vocabulary || {};
            AppState.bookmarks = parsed.bookmarks || {};
            AppState.review = parsed.review || {};
            AppState.notes = parsed.notes || {};
          } else {
            if (parsed.settings) {
              AppState.settings = Object.assign({}, DEFAULT_SETTINGS, AppState.settings, parsed.settings);
              AppState.settings.shortcuts = Object.assign({}, DEFAULT_SHORTCUTS, AppState.settings.shortcuts, (parsed.settings && parsed.settings.shortcuts) || {});
            }
            AppState.progress = Object.assign({}, AppState.progress, parsed.progress || {});
            AppState.mistakes = Object.assign({}, AppState.mistakes, parsed.mistakes || {});
            AppState.vocabulary = Object.assign({}, AppState.vocabulary, parsed.vocabulary || {});
            AppState.bookmarks = Object.assign({}, AppState.bookmarks, parsed.bookmarks || {});
            AppState.review = Object.assign({}, AppState.review, parsed.review || {});
            AppState.notes = Object.assign({}, AppState.notes, parsed.notes || {});
            if (Array.isArray(parsed.history)) {
              const histMap = new Map();
              AppState.history.forEach(function (h) { if (h && h.date) histMap.set(h.date, Object.assign({}, h)); });
              parsed.history.forEach(function (h) {
                if (!h || !h.date) return;
                const cur = histMap.get(h.date);
                if (!cur) {
                  histMap.set(h.date, Object.assign({}, h));
                } else {
                  const idSet = new Set([].concat(cur.practicedIds || [], h.practicedIds || []));
                  cur.practicedIds = Array.from(idSet);
                  cur.sentences = Math.max(cur.sentences || 0, h.sentences || 0, cur.practicedIds.length);
                  cur.totalAccuracy = Math.max(cur.totalAccuracy || 0, h.totalAccuracy || 0);
                  cur.accuracyCount = Math.max(cur.accuracyCount || 0, h.accuracyCount || 0);
                  cur.timeSec = Math.max(cur.timeSec || 0, h.timeSec || 0);
                  histMap.set(h.date, cur);
                }
              });
              AppState.history = Array.from(histMap.values());
            }
          }

          this.saveSettings();
          this.saveProgress();
          this.saveHistory();
          this.saveMistakes();
          this.saveVocabulary();
          this.saveBookmarks();
          this.saveReview();
          this.saveNotes();
        },
        resetAllData() {
          AppState.progress = {};
          AppState.history = [];
          AppState.mistakes = {};
          AppState.vocabulary = {};
          AppState.bookmarks = {};
          AppState.review = {};
          AppState.notes = {};
          try {
            localStorage.removeItem(STORAGE_KEYS.PROGRESS);
            localStorage.removeItem(STORAGE_KEYS.HISTORY);
            localStorage.removeItem(STORAGE_KEYS.MISTAKES);
            localStorage.removeItem(STORAGE_KEYS.VOCABULARY);
            localStorage.removeItem(STORAGE_KEYS.BOOKMARKS);
            localStorage.removeItem(STORAGE_KEYS.REVIEW);
            localStorage.removeItem(STORAGE_KEYS.NOTES);
            localStorage.removeItem(STORAGE_KEYS.SESSION);
          } catch (e) {}
        }
      };

      /* =========================================
         04. DATA SERVICE
      ========================================= */
      const PREVIEW_SAMPLE_DATA = {
        courses: [
          {
            id: 'course_c1',
            name: 'English C1',
            totalCourses: 1,
            totalLessons: 3,
            totalSentences: 9,
            lessons: [
              {
                id: 'lesson_c1_1',
                name: 'Ought to, should, there ought to be',
                totalSentences: 4,
                sentences: [
                  {
                    id: 'c1_1_s1',
                    english: 'We ought to take immediate action to protect endangered wildlife.',
                    vietnamese: 'Chúng ta nên hành động ngay lập tức để bảo vệ động vật hoang dã có nguy cơ tuyệt chủng.',
                    image: 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320"><rect width="640" height="320" rx="18" fill="#E5F0E9"/><circle cx="515" cy="82" r="36" fill="#E5B85C" opacity="0.88"/><path d="M0 248 Q160 180 320 225 T640 205 L640 320 L0 320 Z" fill="#459879" opacity="0.5"/><path d="M0 272 Q200 220 420 262 T640 250 L640 320 L0 320 Z" fill="#28785F"/><g fill="#1D5947"><rect x="108" y="160" width="12" height="72" rx="4"/><circle cx="114" cy="148" r="34"/><rect x="190" y="178" width="10" height="58" rx="4"/><circle cx="195" cy="166" r="26"/></g></svg>'),
                    vocab: ['ought to', 'take immediate action', 'endangered wildlife']
                  },
                  {
                    id: 'c1_1_s2',
                    english: 'There ought to be stricter regulations on industrial carbon emissions.',
                    vietnamese: 'Cần có các quy định nghiêm ngặt hơn về khí thải carbon công nghiệp.',
                    image: '',
                    vocab: ['there ought to be', 'stricter regulations', 'carbon emissions']
                  },
                  {
                    id: 'c1_1_s3',
                    english: 'You should have informed the coordinator before changing the schedule.',
                    vietnamese: 'Lẽ ra bạn nên thông báo cho điều phối viên trước khi thay đổi lịch trình.',
                    image: '',
                    vocab: ['should have informed', 'coordinator']
                  },
                  {
                    id: 'c1_1_s4',
                    english: 'Local communities should collaborate to preserve historical architecture.',
                    vietnamese: 'Các cộng đồng địa phương nên hợp tác để bảo tồn kiến trúc lịch sử.',
                    image: '',
                    vocab: ['collaborate', 'historical architecture']
                  }
                ]
              },
              {
                id: 'lesson_c1_2',
                name: 'Life Stories',
                totalSentences: 3,
                sentences: [
                  {
                    id: 'c1_2_s1',
                    english: 'She overcame numerous obstacles to establish her own research lab.',
                    vietnamese: 'Cô ấy đã vượt qua nhiều trở ngại để thành lập phòng thí nghiệm nghiên cứu của riêng mình.',
                    image: '',
                    vocab: ['overcame numerous obstacles', 'research lab']
                  },
                  {
                    id: 'c1_2_s2',
                    english: 'His lifelong dedication inspired an entire generation of young engineers.',
                    vietnamese: 'Sự cống hiến suốt đời của ông đã truyền cảm hứng cho cả một thế hệ kỹ sư trẻ.',
                    image: '',
                    vocab: ['lifelong dedication', 'inspired']
                  },
                  {
                    id: 'c1_2_s3',
                    english: 'Despite facing early setbacks, they remained determined to succeed.',
                    vietnamese: 'Mặc dù đối mặt với những thất bại ban đầu, họ vẫn kiên định để thành công.',
                    image: '',
                    vocab: ['early setbacks', 'remained determined']
                  }
                ]
              },
              {
                id: 'lesson_c1_3',
                name: 'Environmental Issues',
                totalSentences: 2,
                sentences: [
                  {
                    id: 'c1_3_s1',
                    english: 'Reducing our daily carbon footprint requires mindful consumption habits.',
                    vietnamese: 'Việc giảm dấu chân carbon hằng ngày đòi hỏi thói quen tiêu dùng có ý thức.',
                    image: '',
                    vocab: ['carbon footprint', 'mindful consumption']
                  },
                  {
                    id: 'c1_3_s2',
                    english: 'Renewable energy infrastructure is expanding rapidly across coastal cities.',
                    vietnamese: 'Cơ sở hạ tầng năng lượng tái tạo đang mở rộng nhanh chóng tại các thành phố ven biển.',
                    image: '',
                    vocab: ['renewable energy', 'infrastructure']
                  }
                ]
              }
            ]
          },
          {
            id: 'course_b2',
            name: 'English B2',
            totalLessons: 2,
            totalSentences: 5,
            lessons: [
              {
                id: 'lesson_b2_1',
                name: 'Workplace Communication',
                totalSentences: 3,
                sentences: [
                  {
                    id: 'b2_1_s1',
                    english: 'Clear communication prevents misunderstandings during complex projects.',
                    vietnamese: 'Giao tiếp rõ ràng giúp ngăn ngừa hiểu lầm trong các dự án phức tạp.',
                    image: '',
                    vocab: ['clear communication', 'misunderstandings']
                  },
                  {
                    id: 'b2_1_s2',
                    english: 'Could you clarify the deadline for submitting the quarterly report?',
                    vietnamese: 'Bạn có thể làm rõ hạn chót nộp báo cáo quý được không?',
                    image: '',
                    vocab: ['clarify', 'quarterly report']
                  },
                  {
                    id: 'b2_1_s3',
                    english: 'Constructive feedback helps team members refine their workflow.',
                    vietnamese: 'Phản hồi mang tính xây dựng giúp các thành viên cải thiện quy trình làm việc.',
                    image: '',
                    vocab: ['constructive feedback', 'refine']
                  }
                ]
              },
              {
                id: 'lesson_b2_2',
                name: 'Critical Thinking',
                totalSentences: 2,
                sentences: [
                  {
                    id: 'b2_2_s1',
                    english: 'Students should develop critical thinking skills when evaluating sources.',
                    vietnamese: 'Học sinh nên phát triển kỹ năng tư duy phản biện khi đánh giá nguồn thông tin.',
                    image: '',
                    vocab: ['critical thinking skills', 'evaluating sources']
                  },
                  {
                    id: 'b2_2_s2',
                    english: 'Always verify statistical claims before drawing firm conclusions.',
                    vietnamese: 'Luôn kiểm chứng các tuyên bố thống kê trước khi đưa ra kết luận chắc chắn.',
                    image: '',
                    vocab: ['verify', 'firm conclusions']
                  }
                ]
              }
            ]
          },
          {
            id: 'course_b1',
            name: 'English B1',
            totalLessons: 2,
            totalSentences: 4,
            lessons: [
              {
                id: 'lesson_b1_1',
                name: 'Daily Routines & Habits',
                totalSentences: 2,
                sentences: [
                  {
                    id: 'b1_1_s1',
                    english: 'Drinking enough water every morning boosts your focus.',
                    vietnamese: 'Uống đủ nước mỗi sáng giúp tăng cường sự tập trung của bạn.',
                    image: '',
                    vocab: ['boosts your focus']
                  },
                  {
                    id: 'b1_1_s2',
                    english: 'Consistent short practice sessions yield better results than cramming.',
                    vietnamese: 'Những buổi luyện tập ngắn đều đặn mang lại kết quả tốt hơn việc học dồn.',
                    image: '',
                    vocab: ['consistent', 'yield better results']
                  }
                ]
              },
              {
                id: 'lesson_b1_2',
                name: 'Travel & Culture',
                totalSentences: 2,
                sentences: [
                  {
                    id: 'b1_2_s1',
                    english: 'Exploring local markets offers an authentic glimpse into daily life.',
                    vietnamese: 'Khám phá các khu chợ địa phương mang lại cái nhìn chân thực về đời sống thường ngày.',
                    image: '',
                    vocab: ['authentic glimpse']
                  },
                  {
                    id: 'b1_2_s2',
                    english: 'Learning a few polite phrases always enriches your travel experience.',
                    vietnamese: 'Học một vài câu giao tiếp lịch sự luôn làm phong phú thêm trải nghiệm du lịch.',
                    image: '',
                    vocab: ['enriches']
                  }
                ]
              }
            ]
          }
        ],
        totalCourses: 3,
        totalLessons: 7,
        totalSentences: 18
      };

      const DataService = {
        load(forceRefresh) {
          AppState.data.error = null;
          const hasGAS = typeof window.google !== 'undefined' &&
            window.google.script &&
            window.google.script.run;

          if (!hasGAS) {
            return fetch('./data.json', {
              cache: 'no-store'
            })
              .then(function (response) {
                if (!response.ok) {
                  throw new Error(
                    'Không thể tải data.json: HTTP ' + response.status
                  );
                }

                return response.json();
              })
              .then(function (payload) {
                if (!payload || !Array.isArray(payload.courses)) {
                  throw new Error('Cấu trúc data.json không hợp lệ.');
                }

                StorageService.write(
                  STORAGE_KEYS.SHEET_CACHE,
                  payload
                );

                DataService.applyPayload(payload, 'github');

                if (forceRefresh) {
                  showToast(
                    'Đã làm mới dữ liệu',
                    'Đã cập nhật ' + payload.totalSentences + ' câu.'
                  );
                }

                return AppState.data;
              })
              .catch(function (error) {
                const cached = StorageService.read(
                  STORAGE_KEYS.SHEET_CACHE,
                  null
                );

                if (cached && Array.isArray(cached.courses)) {
                  DataService.applyPayload(cached, 'cache');

                  showToast(
                    'Đang sử dụng dữ liệu đã lưu',
                    'Không thể tải data.json mới.',
                    'warning'
                  );
                } else {
                  AppState.data.source = 'error';
                  AppState.data.error = error.message;

                  showToast(
                    'Lỗi tải dữ liệu',
                    error.message,
                    'error'
                  );
                }

                return AppState.data;
              });
          }

          if (!forceRefresh) {
            const cached = StorageService.read(STORAGE_KEYS.SHEET_CACHE, null);
            if (cached && Array.isArray(cached.courses) && cached.courses.length > 0) {
              this.applyPayload(cached, 'cache');
            }
          }

          return new Promise(function (resolve) {
            window.google.script.run
              .withSuccessHandler(function (payload) {
                if (payload && Array.isArray(payload.courses)) {
                  StorageService.write(STORAGE_KEYS.SHEET_CACHE, payload);
                  DataService.applyPayload(payload, 'gas');
                  if (forceRefresh) {
                    showToast('Đã làm mới dữ liệu', 'Đã cập nhật ' + payload.totalSentences + ' câu.');
                  }
                }
                resolve(AppState.data);
              })
              .withFailureHandler(function (err) {
                const msg = (err && err.message) ? err.message : 'Không thể kết nối Google Apps Script.';
                AppState.data.error = msg;
                if (AppState.data.courses.length === 0) {
                  AppState.data.source = 'error';
                }
                showToast('Lỗi tải dữ liệu', msg, 'error');
                resolve(AppState.data);
              })
              .getLearningData();
          });
        },
        applyPayload(payload, source) {
          const courses = payload.courses || [];
          courses.forEach(function (course) {
            (course.lessons || []).forEach(function (lesson) {
              const grouped = new Map();
              (lesson.groups || []).forEach(function (group) {
                (group.sentences || []).forEach(function (sentence) {
                  grouped.set(sentence.id, Object.assign({}, sentence, {
                    groupId: group.id,
                    sheetId: group.groupId || sentence.sheetId || '',
                    groupImage: group.image || ''
                  }));
                });
              });
              const flat = Array.isArray(lesson.sentences) && lesson.sentences.length
                ? lesson.sentences : Array.from(grouped.values());
              lesson.sentences = flat.map(function (sentence) {
                const item = Object.assign({}, sentence, grouped.get(sentence.id) || {});
                item.audio = /^https:\/\/[^\s]+$/i.test(String(item.audio || '').trim())
                  ? String(item.audio).trim() : '';
                return item;
              });
            });
          });
          AppState.data.totalGroups = payload.totalGroups || courses.reduce(function (sum, course) {
            return sum + (course.lessons || []).reduce(function (n, lesson) {
              return n + new Set(lesson.sentences.map(function (sentence) {
                return sentence.groupId || sentence.id;
              })).size;
            }, 0);
          }, 0);
          AppState.data.courses = courses;
          AppState.data.totalCourses = payload.totalCourses || courses.length;
          AppState.data.totalLessons = payload.totalLessons || 0;
          AppState.data.totalSentences = payload.totalSentences || 0;
          AppState.data.source = source;
          AppState.data.error = null;
          if (source === 'gas' || source === 'preview' || source === 'github') {
            AppState.data.lastSyncAt = new Date().toISOString();
            StorageService.saveSyncMeta();
          }

          const indexMap = new Map();
          courses.forEach(function (course) {
            (course.lessons || []).forEach(function (lesson) {
              (lesson.sentences || []).forEach(function (s, idx) {
                indexMap.set(s.id, { sentence: s, lesson: lesson, course: course, index: idx });
              });
            });
          });
          AppState.sentenceIndexMap = indexMap;
        }
      };

      /* =========================================
         05. AUDIO ENGINE
      ========================================= */
      const AudioEngine = {
        supported: typeof window !== 'undefined' && 'speechSynthesis' in window,
        init() {
          if (!this.supported) return;
          function loadVoices() {
            const all = window.speechSynthesis.getVoices() || [];
            const english = all.filter(function (v) {
              return v.lang && v.lang.toLowerCase().indexOf('en') === 0;
            });
            AppState.audio.voices = english.length > 0 ? english : all;
            if (!AppState.settings.voiceURI && AppState.audio.voices.length > 0) {
              const preferred = AppState.audio.voices.find(function (v) {
                return v.lang.toLowerCase().indexOf('en-us') === 0;
              }) || AppState.audio.voices[0];
              AppState.settings.voiceURI = preferred.voiceURI;
            }
            if (typeof UIEngine !== 'undefined' && UIEngine.updateAudioStatusDOM) {
              UIEngine.updateAudioStatusDOM();
            }
          }
          loadVoices();
          if (typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
            window.speechSynthesis.onvoiceschanged = loadVoices;
          }
        },
        setPlayerStatus(status, isPlaying) {
          AppState.audio.status = status || (isPlaying ? 'playing' : 'ready');
          AppState.audio.isPlaying = !!isPlaying;
          if (typeof UIEngine !== 'undefined' && UIEngine.updateAudioStatusDOM) {
            UIEngine.updateAudioStatusDOM();
          } else {
            const wf = document.getElementById('ws-waveform');
            if (wf) wf.classList.toggle('playing', !!isPlaying);
          }
        },
        stop() {
          AppState.audio.playToken = (AppState.audio.playToken || 0) + 1;
          if (this.media) {
            const media = this.media;
            this.media = null;
            media.onended = media.onerror = media.onplaying = null;
            media.pause();
            media.removeAttribute('src');
            media.load();
          }
          clearTimeout(this.mediaTimeout);
          this.sourceLabel = '';
          if (AppState.audio.loopTimer) {
            clearTimeout(AppState.audio.loopTimer);
            AppState.audio.loopTimer = null;
          }
          AppState.audio.remainingRepeats = 0;
          this.setPlayerStatus(AppState.session.isPaused ? 'paused' : 'ready', false);
          if (this.supported) {
            try { window.speechSynthesis.cancel(); } catch (e) {}
          }
        },
        getSelectedVoice() {
          const uri = AppState.settings.voiceURI;
          if (!uri) return null;
          return AppState.audio.voices.find(function (v) { return v.voiceURI === uri; }) || null;
        },
        getVoiceShortLabel() {
          if (this.sourceLabel) return this.sourceLabel;
          const v = this.getSelectedVoice();
          if (!v) return 'en-US';
          const name = String(v.name || '').replace(/Microsoft\s+|Google\s+/i, '').trim();
          return name.length > 22 ? name.slice(0, 21) + '…' : name;
        },
        speak(text, options) {
          const cleanText = String(text || '').trim();
          if (!cleanText) return;
          if (!this.supported) {
            showToast('Trình duyệt không hỗ trợ phát âm', 'Hãy dùng Chrome, Edge hoặc Safari phiên bản mới.', 'warning');
            return;
          }
          const opts = options || {};
          this.stop();
          const token = AppState.audio.playToken;

          const repeats = typeof opts.repeats === 'number' ? opts.repeats : 1;
          AppState.audio.remainingRepeats = repeats === 0 ? 9999 : repeats;
          const rateToUse = Number(opts.rate || AppState.settings.rate || 1.0);
          AppState.audio.lastRateUsed = rateToUse;

          const self = this;
          function playOnce() {
            if (token !== AppState.audio.playToken) return;
            if (AppState.audio.remainingRepeats <= 0) {
              self.setPlayerStatus(AppState.session.isPaused ? 'paused' : 'ready', false);
              return;
            }
            const utt = new SpeechSynthesisUtterance(cleanText);
            const voice = self.getSelectedVoice();
            if (voice) {
              utt.voice = voice;
              utt.lang = voice.lang;
            } else {
              utt.lang = 'en-US';
            }
            utt.rate = rateToUse;
            utt.pitch = Number(AppState.settings.pitch || 1.0);
            utt.volume = 1.0;

            self.setPlayerStatus('playing', true);
            utt.onend = function () {
              if (token !== AppState.audio.playToken) return;
              AppState.audio.remainingRepeats--;
              if (AppState.audio.remainingRepeats > 0 && AppState.currentView === 'dictation' && !AppState.session.isPaused) {
                const gapMs = Math.max(300, Math.min(2000, Number(AppState.settings.repeatDelayMs || 650)));
                AppState.audio.loopTimer = setTimeout(playOnce, gapMs);
              } else {
                self.setPlayerStatus(AppState.session.isPaused ? 'paused' : 'ready', false);
              }
            };
            utt.onerror = function () {
              if (token !== AppState.audio.playToken) return;
              self.setPlayerStatus(AppState.session.isPaused ? 'paused' : 'ready', false);
            };
            try {
              window.speechSynthesis.speak(utt);
            } catch (e) {
              self.setPlayerStatus('ready', false);
            }
          }
          playOnce();
        },
        speakVocab(phrase) {
          const en = extractEnglishVocab(phrase);
          if (!en) return;
          this.speak(en, { repeats: 1 });
        },
        speakSentence(isAutoPlay, customRate) {
          const sentence = DictationEngine.getCurrentSentence();
          if (!sentence) return;
          const repeats = isAutoPlay ? Number(AppState.settings.autoPlayCount) : 1;
          if (!isAutoPlay) {
            const checked = AppState.session.checked[sentence.id] || {};
            checked.replayCount = (checked.replayCount || 0) + 1;
            AppState.session.checked[sentence.id] = checked;

            const rec = AppState.progress[sentence.id] || {
              sentenceId: sentence.id,
              attempts: 0,
              firstAttemptAccuracy: null,
              latestAccuracy: 0,
              replayCount: 0,
              hintsUsed: 0,
              revealedAnswer: false,
              assisted: false,
              isCompleted: false
            };
            rec.replayCount = (rec.replayCount || 0) + 1;
            AppState.progress[sentence.id] = rec;
            StorageService.saveProgress();
            if (typeof UIEngine !== 'undefined' && UIEngine.updateAudioStatusDOM) {
              UIEngine.updateAudioStatusDOM();
            }
          }
          this.playItems([sentence], { repeats: repeats, rate: customRate });
        },
        playItems(items, options) {
          if (!items.length || (AppState.currentView === 'dictation' && AppState.session.isPaused)) return;
          this.stop();
          const self = this;
          const opts = options || {};
          const token = AppState.audio.playToken;
          const rate = Number(opts.rate || AppState.settings.rate || 1);
          const repeat = opts.repeats === 0 ? Infinity : Math.max(1, Number(opts.repeats) || 1);
          let cycle = 0, index = 0;
          AppState.audio.lastRateUsed = rate;
          function valid() { return token === AppState.audio.playToken && (AppState.currentView !== 'dictation' || !AppState.session.isPaused); }
          function next() {
            if (!valid()) return;
            index++;
            if (index >= items.length) { index = 0; cycle++; }
            if (cycle >= repeat) {
              self.sourceLabel = '';
              self.setPlayerStatus('ready', false);
              return;
            }
            AppState.audio.loopTimer = setTimeout(play, Math.max(300, Number(AppState.settings.repeatDelayMs) || 650));
          }
          function tts(item) {
            if (!valid()) return;
            self.sourceLabel = 'System voice';
            if (!self.supported) {
              showToast('Không thể phát âm', 'Trình duyệt không hỗ trợ giọng đọc hệ thống.', 'warning');
              self.stop(); return;
            }
            const utterance = new SpeechSynthesisUtterance(item.english);
            const voice = self.getSelectedVoice();
            utterance.lang = voice ? voice.lang : 'en-US';
            if (voice) utterance.voice = voice;
            utterance.rate = rate;
            utterance.pitch = Number(AppState.settings.pitch || 1);
            self.setPlayerStatus('playing', true);
            utterance.onend = next;
            utterance.onerror = function () { if (valid()) self.stop(); };
            try { window.speechSynthesis.speak(utterance); } catch (e) { self.stop(); }
          }
          function play() {
            if (!valid()) return;
            const item = items[index];
            if (!item.audio) { tts(item); return; }
            const media = new Audio();
            self.media = media;
            self.sourceLabel = 'Original audio';
            media.preload = 'auto';
            media.playbackRate = rate;
            let settled = false;
            function release() {
              clearTimeout(self.mediaTimeout);
              media.onended = media.onerror = media.onplaying = null;
              media.pause();
              media.removeAttribute('src');
              media.load();
              if (self.media === media) self.media = null;
            }
            function fallback(error) {
              if (settled || !valid()) return;
              settled = true; release();
              if (error && error.name === 'NotAllowedError') {
                self.stop();
                showToast('Hãy bấm nút phát âm', 'Trình duyệt đang chặn tự động phát audio.', 'warning');
                return;
              }
              showToast('Audio gốc không phát được', 'Đang chuyển sang giọng đọc hệ thống.', 'warning');
              tts(item);
            }
            media.onplaying = function () {
              if (!valid()) return;
              clearTimeout(self.mediaTimeout);
              self.setPlayerStatus('playing', true);
            };
            media.onended = function () {
              if (settled || !valid()) return;
              settled = true; release(); next();
            };
            media.onerror = fallback;
            self.setPlayerStatus('playing', true);
            self.mediaTimeout = setTimeout(fallback, 15000);
            media.src = item.audio;
            try { Promise.resolve(media.play()).catch(fallback); } catch (error) { fallback(error); }
          }
          play();
        },
        slowReplay() {
          this.speakSentence(false, 0.75);
        }
      };

      /* =========================================
         06. ANSWER COMPARISON ENGINE
      ========================================= */
      const AnswerEngine = {
        normalizeText(text, strictMode, ignoreCase) {
          let t = String(text || '').normalize('NFKC').replace(/[’‘`]/g, "'").replace(/[“”]/g, '"');
          if (!strictMode) {
            t = t.replace(/[.,!?;:"()]/g, '');
          }
          if (ignoreCase !== false && !strictMode) {
            t = t.toLowerCase();
          }
          return t.replace(/\s+/g, ' ').trim();
        },
        tokenizeDisplay(text) {
          return String(text || '').trim().split(/\s+/).filter(Boolean);
        },
        stripPunct(word) {
          return String(word || '').replace(/^[.,!?;:"'()]+|[.,!?;:"'()]+$/g, '');
        },
        charSimilarity(a, b) {
          const s1 = a.toLowerCase();
          const s2 = b.toLowerCase();
          if (s1 === s2) return 1;
          const len1 = s1.length;
          const len2 = s2.length;
          if (!len1 || !len2) return 0;
          const dp = Array.from({ length: len1 + 1 }, function (_, i) {
            const row = new Array(len2 + 1).fill(0);
            row[0] = i;
            return row;
          });
          for (let j = 0; j <= len2; j++) dp[0][j] = j;
          for (let i = 1; i <= len1; i++) {
            for (let j = 1; j <= len2; j++) {
              const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
              dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
            }
          }
          return 1 - dp[len1][len2] / Math.max(len1, len2);
        },
        compare(typedSentence, targetSentence) {
          const strict = !!AppState.settings.strictMode;
          const ignoreCase = AppState.settings.ignoreCase !== false;

          const targetRawTokens = this.tokenizeDisplay(targetSentence);
          const typedRawTokens = this.tokenizeDisplay(typedSentence);

          const targetNorm = targetRawTokens.map(function (w) {
            return AnswerEngine.normalizeText(w, strict, ignoreCase);
          });
          const typedNorm = typedRawTokens.map(function (w) {
            return AnswerEngine.normalizeText(w, strict, ignoreCase);
          });

          const n = targetNorm.length;
          const m = typedNorm.length;

          const dp = Array.from({ length: n + 1 }, function () {
            return new Array(m + 1).fill(0);
          });
          for (let i = 0; i <= n; i++) dp[i][0] = i;
          for (let j = 0; j <= m; j++) dp[0][j] = j;

          for (let i = 1; i <= n; i++) {
            for (let j = 1; j <= m; j++) {
              if (targetNorm[i - 1] === typedNorm[j - 1]) {
                dp[i][j] = dp[i - 1][j - 1];
              } else {
                dp[i][j] = 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
              }
            }
          }

          // Backtrack word alignment
          const ops = [];
          let i = n;
          let j = m;
          while (i > 0 || j > 0) {
            if (i > 0 && j > 0 && targetNorm[i - 1] === typedNorm[j - 1]) {
              ops.push({ type: 'match', expected: targetRawTokens[i - 1], typed: typedRawTokens[j - 1], targetIdx: i - 1 });
              i--; j--;
            } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
              const sim = this.charSimilarity(targetNorm[i - 1], typedNorm[j - 1]);
              ops.push({
                type: sim >= 0.5 ? 'spelling' : 'sub',
                expected: targetRawTokens[i - 1],
                typed: typedRawTokens[j - 1],
                targetIdx: i - 1
              });
              i--; j--;
            } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
              ops.push({ type: 'missing', expected: targetRawTokens[i - 1], typed: '', targetIdx: i - 1 });
              i--;
            } else {
              ops.push({ type: 'extra', expected: '', typed: typedRawTokens[j - 1], targetIdx: -1 });
              j--;
            }
          }
          ops.reverse();

          let S = 0, D = 0, I = 0, correctCount = 0;
          const wrongWords = [];
          ops.forEach(function (op) {
            if (op.type === 'match') {
              correctCount++;
            } else if (op.type === 'spelling' || op.type === 'sub') {
              S++;
              wrongWords.push(AnswerEngine.stripPunct(op.expected));
            } else if (op.type === 'missing') {
              D++;
              wrongWords.push(AnswerEngine.stripPunct(op.expected));
            } else if (op.type === 'extra') {
              I++;
            }
          });

          const N = Math.max(1, n);
          const accuracy = Math.round(Math.max(0, 1 - (S + D + I) / N) * 100);
          const isPerfect = (S === 0 && D === 0 && I === 0);

          return {
            ops: ops,
            totalWords: n,
            correctCount: correctCount,
            errorCount: S + D + I,
            accuracy: accuracy,
            isPerfect: isPerfect,
            wrongWords: wrongWords
          };
        },
        compareEditableSlots(typedEditableArr, editableSlots) {
          const strict = !!AppState.settings.strictMode;
          const ignoreCase = AppState.settings.ignoreCase !== false;
          const n = editableSlots.length;
          if (n === 0) {
            return { ops: [], totalWords: 0, correctCount: 0, errorCount: 0, accuracy: 100, isPerfect: true, wrongWords: [] };
          }
          let correctCount = 0;
          let errorCount = 0;
          const wrongWords = [];
          const ops = [];

          for (let i = 0; i < n; i++) {
            const slot = editableSlots[i];
            const expected = slot.raw;
            const targetNorm = AnswerEngine.normalizeText(slot.clean || slot.raw, strict, ignoreCase);
            const typedRaw = (typedEditableArr[i] || '').trim();
            const typedNorm = AnswerEngine.normalizeText(typedRaw, strict, ignoreCase);

            if (typedNorm === targetNorm) {
              correctCount++;
              ops.push({ type: 'match', expected: expected, typed: typedRaw || expected, targetIdx: slot.index });
            } else if (!typedNorm) {
              errorCount++;
              wrongWords.push(AnswerEngine.stripPunct(expected));
              ops.push({ type: 'missing', expected: expected, typed: '', targetIdx: slot.index });
            } else {
              errorCount++;
              wrongWords.push(AnswerEngine.stripPunct(expected));
              const sim = AnswerEngine.charSimilarity(targetNorm, typedNorm);
              ops.push({
                type: sim >= 0.5 ? 'spelling' : 'sub',
                expected: expected,
                typed: typedRaw,
                targetIdx: slot.index
              });
            }
          }

          const accuracy = Math.round(Math.max(0, 1 - errorCount / Math.max(1, n)) * 100);
          return {
            ops: ops,
            totalWords: n,
            correctCount: correctCount,
            errorCount: errorCount,
            accuracy: accuracy,
            isPerfect: errorCount === 0,
            wrongWords: wrongWords
          };
        }
      };

      /* =========================================
         07. DICTATION ENGINE
      ========================================= */
      const DictationEngine = {
        isFreeTypeMode(diff) {
          return diff === 'expert' || diff === 'blind';
        },
        startSession(config) {
          AudioEngine.stop();
          clearTimeout(AppState.ui.autoNextTimer);
          AppState.ui.pendingReviewConfirm = false;
          AppState.ui.noteOpenFor = null;

          const original = config.sentences || [];
          const buckets = new Map();
          original.forEach(function (sentence) {
            const key = sentence.groupId || sentence.id;
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(sentence);
          });
          const sentences = Array.from(buckets.values()).flatMap(function (items) {
            return items.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
          });
          const requested = original[config.startIndex || 0];
          const restoredIndex = requested ? sentences.findIndex(function (x) { return x.id === requested.id; }) : 0;
          if (sentences.length === 0) {
            showToast('Không có câu nào', 'Danh sách luyện tập hiện đang trống.', 'warning');
            return;
          }

          AppState.session = {
            mode: config.mode || 'lesson',
            title: config.title || 'Bài học',
            subtitle: config.subtitle || '',
            courseId: config.courseId || null,
            lessonId: config.lessonId || null,
            sentenceIndex: Math.max(0, restoredIndex),
            sentences: sentences,
            answers: config.answers || {},
            rawAnswersByMode: config.rawAnswersByMode || {},
            checked: config.checked || {},
            slotReveals: config.slotReveals || {},
            undoStack: {},
            redoStack: {},
            startedAt: Date.now(),
            elapsedTime: config.elapsedTime || 0,
            lastRecordedTime: config.elapsedTime || 0,
            isPaused: false,
            isCompleted: false
          };

          AppState.ui.activeSlotIndex = 0;
          AppState.currentView = 'dictation';
          TimerManager.start();
          UIEngine.render();

          if (AppState.settings.autoPlay) {
            scheduleSentenceAudio(250);
          }
        },
        startLesson(courseId, lessonId, resume) {
          const course = AppState.data.courses.find(function (c) { return c.id === courseId; });
          if (!course) return;
          const lesson = course.lessons.find(function (l) { return l.id === lessonId; });
          if (!lesson) return;
          AppState.currentCourse = course;
          AppState.currentLesson = lesson;

          let startIndex = 0;
          if (resume) {
            const firstIncomplete = lesson.sentences.findIndex(function (s) {
              const p = AppState.progress[s.id];
              return !p || !p.isCompleted;
            });
            startIndex = firstIncomplete === -1 ? 0 : firstIncomplete;
          }

          this.startSession({
            mode: 'lesson',
            title: lesson.name,
            subtitle: course.name,
            courseId: course.id,
            lessonId: lesson.id,
            sentences: lesson.sentences,
            startIndex: startIndex
          });
        },
        getCurrentSentence() {
          if (!AppState.session.sentences || AppState.session.sentences.length === 0) return null;
          return AppState.session.sentences[AppState.session.sentenceIndex] || null;
        },
        getDifficulty() {
          return AppState.settings.difficulty || 'advanced';
        },
        setDifficulty(nextDiff) {
          const prevDiff = this.getDifficulty();
          if (prevDiff === nextDiff) return;
          const sentence = this.getCurrentSentence();

          if (sentence) {
            if (!AppState.session.rawAnswersByMode[sentence.id]) {
              AppState.session.rawAnswersByMode[sentence.id] = {};
            }
            const currentFullText = this.buildFullSentenceFromSlots(sentence);
            AppState.session.rawAnswersByMode[sentence.id][prevDiff] = AppState.session.answers[sentence.id] || '';

            // Update active difficulty before rebuilding target slots
            AppState.settings.difficulty = nextDiff;
            StorageService.saveSettings();

            const savedForNext = AppState.session.rawAnswersByMode[sentence.id][nextDiff];
            if (typeof savedForNext === 'string' && savedForNext.length > 0) {
              AppState.session.answers[sentence.id] = savedForNext;
            } else if (this.isFreeTypeMode(nextDiff)) {
              AppState.session.answers[sentence.id] = currentFullText;
            } else {
              const tokens = AnswerEngine.tokenizeDisplay(currentFullText);
              const nextEditable = this.getEditableSlots(sentence);
              if (this.isFreeTypeMode(prevDiff)) {
                const mapped = nextEditable.map(function (slot) {
                  return tokens[slot.index] || '';
                });
                AppState.session.answers[sentence.id] = mapped.join('\u0001');
              } else {
                const prevFlat = currentFullText ? AnswerEngine.tokenizeDisplay(currentFullText) : [];
                const mapped = nextEditable.map(function (slot, i) {
                  return prevFlat[slot.index] || prevFlat[i] || '';
                });
                AppState.session.answers[sentence.id] = mapped.join('\u0001');
              }
            }
          } else {
            AppState.settings.difficulty = nextDiff;
            StorageService.saveSettings();
          }

          AppState.ui.activeSlotIndex = 0;
          StorageService.saveActiveSession();
          UIEngine.renderDictationStageOnly();
        },
        // Compute which word indices are editable blanks vs static context words
        getWordSlots(sentence, forceDiff) {
          if (!sentence) return [];
          const tokens = AnswerEngine.tokenizeDisplay(sentence.english);
          const diff = forceDiff || this.getDifficulty();

          if (diff === 'expert' || diff === 'blind') {
            return tokens.map(function (tok, idx) {
              return { index: idx, raw: tok, clean: AnswerEngine.stripPunct(tok), editable: true, prefill: '' };
            });
          }

          if (diff === 'vocab' && sentence.vocab && sentence.vocab.length > 0) {
            const vocabRanges = VocabularyEngine.findTokenRanges(tokens, sentence.vocab);
            if (vocabRanges.size > 0) {
              return tokens.map(function (tok, idx) {
                return {
                  index: idx,
                  raw: tok,
                  clean: AnswerEngine.stripPunct(tok),
                  editable: vocabRanges.has(idx),
                  prefill: vocabRanges.has(idx) ? '' : tok
                };
              });
            }
          }

          if (diff === 'mistake') {
            const wrongSet = new Set();
            const mRec = AppState.mistakes[sentence.id];
            if (mRec && mRec.wrongWords) {
              Object.keys(mRec.wrongWords).forEach(function (w) { wrongSet.add(w.toLowerCase()); });
            }
            const curChecked = AppState.session.checked[sentence.id];
            if (curChecked && curChecked.result && curChecked.result.wrongWords) {
              curChecked.result.wrongWords.forEach(function (w) { if (w) wrongSet.add(w.toLowerCase()); });
            }
            if (wrongSet.size > 0) {
              const hasAnyMatch = tokens.some(function (tok) {
                return wrongSet.has(AnswerEngine.stripPunct(tok).toLowerCase());
              });
              if (hasAnyMatch) {
                return tokens.map(function (tok, idx) {
                  const isWrong = wrongSet.has(AnswerEngine.stripPunct(tok).toLowerCase());
                  return {
                    index: idx,
                    raw: tok,
                    clean: AnswerEngine.stripPunct(tok),
                    editable: isWrong,
                    prefill: isWrong ? '' : tok
                  };
                });
              }
            }
          }

          if (diff === 'intermediate') {
            // Keep ~40% deterministic words visible as anchors
            return tokens.map(function (tok, idx) {
              const hash = (tok.charCodeAt(0) + idx * 7) % 5;
              const isStatic = tokens.length > 3 && (hash === 0 || hash === 3);
              return {
                index: idx,
                raw: tok,
                clean: AnswerEngine.stripPunct(tok),
                editable: !isStatic,
                prefill: isStatic ? tok : ''
              };
            });
          }

          // 'basic', 'advanced', or fallback -> all words editable
          return tokens.map(function (tok, idx) {
            return {
              index: idx,
              raw: tok,
              clean: AnswerEngine.stripPunct(tok),
              editable: true,
              prefill: ''
            };
          });
        },
        getEditableSlots(sentence) {
          return this.getWordSlots(sentence).filter(function (s) { return s.editable; });
        },
        getTypedSlotsArray(sentence) {
          const editable = this.getEditableSlots(sentence);
          const saved = AppState.session.answers[sentence.id] || '';
          const parts = saved.split('\u0001'); // unit separator for exact slot mapping
          return editable.map(function (_, i) { return parts[i] || ''; });
        },
        pushUndoState(sentence) {
          if (!sentence) return;
          if (!AppState.session.undoStack[sentence.id]) AppState.session.undoStack[sentence.id] = [];
          const stack = AppState.session.undoStack[sentence.id];
          const cur = AppState.session.answers[sentence.id] || '';
          if (stack[stack.length - 1] !== cur) {
            stack.push(cur);
            if (stack.length > 30) stack.shift();
          }
          AppState.session.redoStack[sentence.id] = [];
        },
        undo(sentence) {
          const stack = AppState.session.undoStack[sentence.id];
          if (!stack || stack.length === 0) return false;
          if (!AppState.session.redoStack[sentence.id]) AppState.session.redoStack[sentence.id] = [];
          AppState.session.redoStack[sentence.id].push(AppState.session.answers[sentence.id] || '');
          AppState.session.answers[sentence.id] = stack.pop();
          StorageService.scheduleSaveActiveSession();
          return true;
        },
        redo(sentence) {
          const stack = AppState.session.redoStack[sentence.id];
          if (!stack || stack.length === 0) return false;
          if (!AppState.session.undoStack[sentence.id]) AppState.session.undoStack[sentence.id] = [];
          AppState.session.undoStack[sentence.id].push(AppState.session.answers[sentence.id] || '');
          AppState.session.answers[sentence.id] = stack.pop();
          StorageService.scheduleSaveActiveSession();
          return true;
        },
        setTypedSlotsArray(sentence, arr, skipUndo) {
          if (!skipUndo) this.pushUndoState(sentence);
          const diff = this.getDifficulty();
          const encoded = arr.join('\u0001');
          AppState.session.answers[sentence.id] = encoded;
          if (!AppState.session.rawAnswersByMode[sentence.id]) AppState.session.rawAnswersByMode[sentence.id] = {};
          AppState.session.rawAnswersByMode[sentence.id][diff] = encoded;
          StorageService.scheduleSaveActiveSession();
        },
        buildFullSentenceFromSlots(sentence) {
          const diff = this.getDifficulty();
          if (this.isFreeTypeMode(diff)) {
            return AppState.session.answers[sentence.id] || '';
          }
          const slots = this.getWordSlots(sentence);
          const typedEditable = this.getTypedSlotsArray(sentence);
          let editIdx = 0;
          const words = [];
          slots.forEach(function (slot) {
            if (slot.editable) {
              const val = (typedEditable[editIdx] || '').trim();
              if (val) words.push(val);
              editIdx++;
            } else {
              words.push(slot.raw);
            }
          });
          return words.join(' ');
        },
        checkCurrentAnswer() {
          const sentence = this.getCurrentSentence();
          if (!sentence) return;
          clearTimeout(AppState.ui.autoNextTimer);

          const diff = this.getDifficulty();
          const typedSentence = this.buildFullSentenceFromSlots(sentence);
          let result;
          if (diff === 'intermediate' || diff === 'vocab' || diff === 'mistake') {
            const editableSlots = this.getEditableSlots(sentence);
            const typedEditable = this.getTypedSlotsArray(sentence);
            const fullSentenceTokens = AnswerEngine.tokenizeDisplay(sentence.english);
            if (editableSlots.length < fullSentenceTokens.length) {
              result = AnswerEngine.compareEditableSlots(typedEditable, editableSlots);
            } else {
              result = AnswerEngine.compare(typedSentence, sentence.english);
            }
          } else {
            result = AnswerEngine.compare(typedSentence, sentence.english);
          }

          const prevChecked = AppState.session.checked[sentence.id] || {};
          const slotRevealMap = AppState.session.slotReveals[sentence.id] || {};
          const hintsUsed = Object.values(slotRevealMap).reduce(function (acc, v) { return acc + (v > 0 ? 1 : 0); }, 0);
          const revealed = !!prevChecked.revealed;
          const everRevealed = !!prevChecked.everRevealed || revealed;

          const isFirstCheck = typeof prevChecked.firstAccuracy !== 'number';
          const firstAcc = isFirstCheck ? result.accuracy : prevChecked.firstAccuracy;
          const reviewedBefore = !!prevChecked.reviewedInSession;

          AppState.session.checked[sentence.id] = {
            result: result,
            accuracy: result.accuracy,
            firstAccuracy: firstAcc,
            revealed: revealed,
            everRevealed: everRevealed,
            hintsUsed: hintsUsed,
            replayCount: prevChecked.replayCount || 0,
            typed: typedSentence,
            checkedOnce: true,
            reviewedInSession: true
          };

          // Persist to Progress, History, Mistakes, Review
          const existing = AppState.progress[sentence.id] || {
            sentenceId: sentence.id,
            attempts: 0,
            firstAttemptAccuracy: null,
            latestAccuracy: 0,
            replayCount: 0,
            hintsUsed: 0,
            revealedAnswer: false,
            assisted: false,
            isCompleted: false,
            lastStudiedAt: null
          };

          existing.attempts = (existing.attempts || 0) + 1;
          if (existing.firstAttemptAccuracy === null) {
            existing.firstAttemptAccuracy = result.accuracy;
            existing.assisted = (hintsUsed > 0 || everRevealed);
          }
          existing.latestAccuracy = result.accuracy;
          existing.hintsUsed = Math.max(existing.hintsUsed || 0, hintsUsed);
          existing.revealedAnswer = existing.revealedAnswer || everRevealed;
          existing.isCompleted = existing.isCompleted || (result.isPerfect && !everRevealed);
          existing.lastStudiedAt = new Date().toISOString();
          AppState.progress[sentence.id] = existing;
          StorageService.saveProgress();

          // Update daily history (tracks attempts + unique sentence IDs)
          StatisticsEngine.recordCheck(sentence.id, result.accuracy);

          // Update Mistakes & Spaced Repetition (advance streak at most once per review cycle)
          const isClean = result.isPerfect && !everRevealed && hintsUsed === 0;
          ReviewEngine.recordOutcome(sentence.id, isClean, result.wrongWords, reviewedBefore);

          AppState.ui.pendingReviewConfirm = false;
          StorageService.flushSaveActiveSession();
          if (AppState.ui.batchChecking) return;
          UIEngine.updateAccuracyRingDOM(result.accuracy);
          UIEngine.updateFeedbackDOM();
          UIEngine.updateDockDOM();
          UIEngine.updateAllSlotsStateDOM();
          UIEngine.renderWorkspaceTopbarOnly();
          UIEngine.updateSidebarBadges();

          if (result.isPerfect && groupAllCorrect() && AppState.settings.autoNext && !revealed && !AppState.session.isPaused) {
            clearTimeout(AppState.ui.autoNextTimer);
            AppState.ui.autoNextTimer = setTimeout(function () {
              DictationEngine.nextSentence();
            }, AppState.settings.autoNextDelay || 2000);
          }
        },
        retryCurrentSentence() {
          const sentence = this.getCurrentSentence();
          if (!sentence) return;
          clearTimeout(AppState.ui.autoNextTimer);
          delete AppState.session.answers[sentence.id];
          if (AppState.session.rawAnswersByMode[sentence.id]) {
            delete AppState.session.rawAnswersByMode[sentence.id][this.getDifficulty()];
          }
          if (AppState.session.checked[sentence.id]) {
            delete AppState.session.checked[sentence.id].result;
            AppState.session.checked[sentence.id].revealed = false;
          }
          delete AppState.session.slotReveals[sentence.id];
          AppState.ui.activeSlotIndex = 0;
          StorageService.flushSaveActiveSession();
          UIEngine.renderDictationStageOnly();
          UIEngine.focusDictationInput();
        },
        toggleRevealAnswer() {
          const sentence = this.getCurrentSentence();
          if (!sentence) return;
          clearTimeout(AppState.ui.autoNextTimer);
          const prev = AppState.session.checked[sentence.id] || {};
          const nextRevealed = !prev.revealed;
          prev.revealed = nextRevealed;
          if (nextRevealed) {
            prev.everRevealed = true;
            prev.accuracy = typeof prev.accuracy === 'number' ? prev.accuracy : 0;
            const rec = AppState.progress[sentence.id] || {
              sentenceId: sentence.id,
              attempts: 1,
              firstAttemptAccuracy: 0,
              latestAccuracy: 0,
              replayCount: 0,
              hintsUsed: 0,
              revealedAnswer: true,
              assisted: true,
              isCompleted: false,
              lastStudiedAt: new Date().toISOString()
            };
            rec.revealedAnswer = true;
            rec.assisted = true;
            if (rec.firstAttemptAccuracy === null) rec.firstAttemptAccuracy = 0;
            AppState.progress[sentence.id] = rec;
            StorageService.saveProgress();
            ReviewEngine.recordOutcome(sentence.id, false, [], !!prev.reviewedInSession);
            prev.reviewedInSession = true;
          }
          AppState.session.checked[sentence.id] = prev;
          StorageService.flushSaveActiveSession();
          UIEngine.renderDictationStageOnly();
        },
        goToSentence(index) {
          if (index < 0 || index >= AppState.session.sentences.length) return;
          clearTimeout(AppState.ui.autoNextTimer);
          AudioEngine.stop();
          AppState.ui.pendingReviewConfirm = false;
          AppState.session.sentenceIndex = index;
          AppState.ui.activeSlotIndex = 0;
          StorageService.flushSaveActiveSession();
          UIEngine.render();
          if (AppState.settings.autoPlay && !AppState.session.isPaused) {
            scheduleSentenceAudio(220);
          }
        },
        nextSentence() {
          const indices = groupIndices();
          const last = indices[indices.length - 1];
          if (last < AppState.session.sentences.length - 1) {
            this.goToSentence(last + 1);
          } else {
            const uncheckedCount = AppState.session.sentences.filter(function (s) {
              const c = AppState.session.checked[s.id];
              return !c || (!c.result && !c.everRevealed);
            }).length;
            if (uncheckedCount > 0) {
              AppState.ui.pendingReviewConfirm = true;
              showConfirm(
                'Còn ' + uncheckedCount + ' câu chưa làm',
                'Bạn còn ' + uncheckedCount + ' câu chưa kiểm tra trong phiên này. Bạn có muốn hoàn thành phiên học ngay bây giờ không?',
                function () {
                  AppState.ui.pendingReviewConfirm = false;
                  DictationEngine.finishSession();
                },
                'Hoàn thành phiên'
              );
              return;
            }
            this.finishSession();
          }
        },
        prevSentence() {
          const first = groupIndices()[0];
          if (first > 0) {
            const previous = AppState.session.sentences[first - 1];
            const key = previous.groupId || previous.id;
            const index = AppState.session.sentences.findIndex(function (x) { return (x.groupId || x.id) === key; });
            this.goToSentence(index);
          }
        },
        finishSession() {
          AudioEngine.stop();
          TimerManager.stop();
          clearTimeout(AppState.ui.autoNextTimer);
          AppState.session.isCompleted = true;
          const deltaSec = Math.max(0, (AppState.session.elapsedTime || 0) - (AppState.session.lastRecordedTime || 0));
          StatisticsEngine.recordTime(deltaSec);
          AppState.session.lastRecordedTime = AppState.session.elapsedTime || 0;
          StorageService.clearSavedSession();
          AppState.currentView = 'results';
          if (AppState.focusMode) {
            AppState.focusMode = false;
            document.body.classList.remove('focus-mode');
          }
          UIEngine.render();
        }
      };

      /* =========================================
         08. HINT ENGINE
      ========================================= */
      const HintEngine = {
        getSlotRevealLevel(sentenceId, slotIdx) {
          const map = AppState.session.slotReveals[sentenceId] || {};
          return map[slotIdx] || 0;
        },
        applyNextHint() {
          const sentence = DictationEngine.getCurrentSentence();
          if (!sentence) return;
          const editable = DictationEngine.getEditableSlots(sentence);
          if (editable.length === 0) return;

          const typedArr = DictationEngine.getTypedSlotsArray(sentence);
          let targetEditIdx = AppState.ui.activeSlotIndex || 0;
          if (targetEditIdx >= editable.length) targetEditIdx = 0;

          // If current slot already matches, find next unsolved slot
          const curSlot = editable[targetEditIdx];
          if (curSlot && (typedArr[targetEditIdx] || '').toLowerCase() === curSlot.clean.toLowerCase()) {
            const nextUnsolved = editable.findIndex(function (s, idx) {
              return (typedArr[idx] || '').toLowerCase() !== s.clean.toLowerCase();
            });
            if (nextUnsolved !== -1) targetEditIdx = nextUnsolved;
          }

          const slot = editable[targetEditIdx];
          if (!slot) return;

          if (!AppState.session.slotReveals[sentence.id]) {
            AppState.session.slotReveals[sentence.id] = {};
          }
          const currentLevel = AppState.session.slotReveals[sentence.id][targetEditIdx] || 0;
          const nextLevel = Math.min(4, currentLevel + 1);
          AppState.session.slotReveals[sentence.id][targetEditIdx] = nextLevel;

          if (nextLevel === 3) {
            AudioEngine.speak(slot.clean || slot.raw, { repeats: 1 });
            showToast('Gợi ý cấp 3', 'Đang phát âm riêng từ cần điền.');
          } else if (nextLevel === 4) {
            typedArr[targetEditIdx] = slot.clean;
            DictationEngine.setTypedSlotsArray(sentence, typedArr);
          }

          AppState.ui.activeSlotIndex = targetEditIdx;
          StorageService.saveActiveSession();
          UIEngine.renderDictationStageOnly();
          UIEngine.focusDictationInput();
        }
      };

      /* =========================================
         09. VOCABULARY ENGINE
      ========================================= */
      const VocabularyEngine = {
        findTokenRanges(tokens, vocabList) {
          const matchedIndices = new Set();
          if (!vocabList || vocabList.length === 0) return matchedIndices;
          const normTokens = tokens.map(function (t) {
            return AnswerEngine.stripPunct(t).toLowerCase();
          });

          vocabList.forEach(function (phrase) {
            const enPhrase = extractEnglishVocab(phrase);
            const words = String(enPhrase || '').trim().split(/\s+/).filter(Boolean).map(function (w) {
              return AnswerEngine.stripPunct(w).toLowerCase();
            });
            if (words.length === 0) return;
            for (let i = 0; i <= normTokens.length - words.length; i++) {
              let allMatch = true;
              for (let j = 0; j < words.length; j++) {
                if (normTokens[i + j] !== words[j]) {
                  allMatch = false;
                  break;
                }
              }
              if (allMatch) {
                for (let j = 0; j < words.length; j++) {
                  matchedIndices.add(i + j);
                }
              }
            }
          });
          return matchedIndices;
        },
        renderTokensWithContinuousHighlight(tokens, vocabSet) {
          let html = '';
          let i = 0;
          while (i < tokens.length) {
            if (vocabSet.has(i)) {
              let j = i;
              const inner = [];
              while (j < tokens.length && vocabSet.has(j)) {
                const tok = tokens[j];
                inner.push('<span class="diff-token" data-speak-word="' + escapeHtml(AnswerEngine.stripPunct(tok)) + '" title="Bấm để nghe từ này">' + escapeHtml(tok) + '</span>');
                j++;
              }
              html += '<span class="vocab-highlight">' + inner.join(' ') + '</span>';
              if (j < tokens.length) html += ' ';
              i = j;
            } else {
              const tok = tokens[i];
              html += '<span class="diff-token" data-speak-word="' + escapeHtml(AnswerEngine.stripPunct(tok)) + '" title="Bấm để nghe từ này">' + escapeHtml(tok) + '</span>';
              if (i < tokens.length - 1) html += ' ';
              i++;
            }
          }
          return html;
        },
        makeKey(sentenceId, phrase) {
          return sentenceId + '::' + extractEnglishVocab(phrase).toLowerCase();
        },
        isSaved(sentenceId, phrase) {
          return !!AppState.vocabulary[this.makeKey(sentenceId, phrase)];
        },
        toggleSave(sentence, phrase) {
          const key = this.makeKey(sentence.id, phrase);
          const gloss = splitVocabGloss(phrase);
          if (AppState.vocabulary[key]) {
            delete AppState.vocabulary[key];
            StorageService.saveVocabulary();
            showToast('Đã bỏ lưu từ vựng', '"' + gloss.en + '" đã được gỡ khỏi sổ tay.');
          } else {
            const meta = findSentenceMeta(sentence.id);
            AppState.vocabulary[key] = {
              id: key,
              phrase: phrase,
              sentenceId: sentence.id,
              english: sentence.english,
              vietnamese: sentence.vietnamese || '',
              courseId: meta ? meta.course.id : '',
              courseName: meta ? meta.course.name : 'Tự do',
              lessonName: meta ? meta.lesson.name : '',
              mastered: false,
              savedAt: new Date().toISOString()
            };
            StorageService.saveVocabulary();
            showToast('Đã lưu từ vựng', 'Đã thêm "' + gloss.en + '" vào sổ tay của bạn.');
          }
          UIEngine.updateSidebarBadges();
          if (AppState.currentView === 'dictation') {
            UIEngine.updateFeedbackDOM();
          } else if (AppState.currentView === 'vocabulary' || AppState.currentView === 'flashcards') {
            UIEngine.render();
          }
        },
        toggleMastered(key) {
          if (!AppState.vocabulary[key]) return;
          AppState.vocabulary[key].mastered = !AppState.vocabulary[key].mastered;
          StorageService.saveVocabulary();
          UIEngine.render();
        },
        remove(key) {
          delete AppState.vocabulary[key];
          StorageService.saveVocabulary();
          UIEngine.updateSidebarBadges();
          UIEngine.render();
        },
        getAllItems() {
          return Object.values(AppState.vocabulary).sort(function (a, b) {
            return String(b.savedAt || '').localeCompare(String(a.savedAt || ''));
          });
        },
        getAllSheetVocab() {
          const list = [];
          const seen = new Set();
          (AppState.data.courses || []).forEach(function (c) {
            (c.lessons || []).forEach(function (l) {
              (l.sentences || []).forEach(function (s) {
                (s.vocab || []).forEach(function (phrase) {
                  const key = VocabularyEngine.makeKey(s.id, phrase);
                  if (seen.has(key)) return;
                  seen.add(key);
                  const savedItem = AppState.vocabulary[key];
                  list.push({
                    id: key,
                    phrase: phrase,
                    sentenceId: s.id,
                    english: s.english,
                    vietnamese: s.vietnamese || '',
                    courseId: c.id,
                    courseName: c.name,
                    lessonName: l.name,
                    mastered: savedItem ? !!savedItem.mastered : false,
                    isSaved: !!savedItem
                  });
                });
              });
            });
          });
          return list;
        },
        startVocabPractice(useAllSheet) {
          const items = useAllSheet ? this.getAllSheetVocab() : this.getAllItems();
          const sentenceMap = new Map();
          items.forEach(function (v) {
            const meta = findSentenceMeta(v.sentenceId);
            if (meta && !sentenceMap.has(meta.sentence.id)) {
              sentenceMap.set(meta.sentence.id, meta.sentence);
            }
          });
          const sentences = Array.from(sentenceMap.values());
          if (sentences.length === 0) {
            showToast('Chưa có từ vựng phù hợp', 'Hãy lưu ít nhất một cụm từ để luyện nghe.', 'warning');
            return;
          }
          AppState.settings.difficulty = 'vocab';
          StorageService.saveSettings();
          DictationEngine.startSession({
            mode: 'vocab',
            title: 'Luyện nghe từ vựng',
            subtitle: useAllSheet ? 'Toàn bộ từ vựng' : 'Sổ tay từ vựng cá nhân',
            sentences: sentences
          });
        },
        exportCSV() {
          const items = this.getAllItems();
          if (items.length === 0) {
            showToast('Danh sách trống', 'Chưa có cụm từ nào để xuất.', 'warning');
            return;
          }
          const rows = [['English Phrase', 'Vietnamese Gloss', 'English Sentence', 'Vietnamese Sentence', 'Course', 'Lesson', 'Mastered']];
          items.forEach(function (item) {
            const gloss = splitVocabGloss(item.phrase);
            rows.push([
              gloss.en,
              gloss.vi,
              item.english,
              item.vietnamese,
              item.courseName,
              item.lessonName,
              item.mastered ? 'Yes' : 'No'
            ].map(function (cell) {
              return '"' + String(cell || '').replace(/"/g, '""') + '"';
            }));
          });
          const blob = new Blob(['\uFEFF' + rows.map(function (r) { return r.join(','); }).join('\n')], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'henglish_vocabulary_' + todayISO() + '.csv';
          a.click();
          URL.revokeObjectURL(url);
          showToast('Đã xuất từ vựng', 'Tệp CSV đã được tải xuống.');
        }
      };

      /* =========================================
         10. REVIEW ENGINE
      ========================================= */
      const ReviewEngine = {
        recordOutcome(sentenceId, isCleanSuccess, wrongWords, alreadyReviewedInSession) {
          const now = Date.now();
          const rev = AppState.review[sentenceId] || { streak: 0, nextReviewAt: null, lastReviewedAt: null };
          if (isCleanSuccess) {
            if (!alreadyReviewedInSession) {
              rev.streak = (rev.streak || 0) + 1;
            } else if (!rev.streak) {
              rev.streak = 1;
            }
            let delay = APP_CONFIG.SPACED_INTERVALS_MS.streak1;
            if (rev.streak === 2) delay = APP_CONFIG.SPACED_INTERVALS_MS.streak2;
            else if (rev.streak === 3) delay = APP_CONFIG.SPACED_INTERVALS_MS.streak3;
            else if (rev.streak === 4) delay = APP_CONFIG.SPACED_INTERVALS_MS.streak4;
            else if (rev.streak >= 5) delay = APP_CONFIG.SPACED_INTERVALS_MS.mastered;
            rev.nextReviewAt = new Date(now + delay).toISOString();
          } else {
            rev.streak = 0;
            rev.nextReviewAt = new Date(now + APP_CONFIG.SPACED_INTERVALS_MS.wrong).toISOString();

            const m = AppState.mistakes[sentenceId] || { count: 0, wrongWords: {}, lastAt: null };
            m.count = (m.count || 0) + 1;
            m.lastAt = new Date(now).toISOString();
            (wrongWords || []).forEach(function (w) {
              if (!w) return;
              const key = w.toLowerCase();
              m.wrongWords[key] = (m.wrongWords[key] || 0) + 1;
            });
            AppState.mistakes[sentenceId] = m;
            StorageService.saveMistakes();
          }
          rev.lastReviewedAt = new Date(now).toISOString();
          AppState.review[sentenceId] = rev;
          StorageService.saveReview();
        },
        toggleBookmark(sentenceId) {
          if (!sentenceId) return;
          if (AppState.bookmarks[sentenceId]) {
            delete AppState.bookmarks[sentenceId];
            showToast('Đã bỏ đánh dấu', 'Câu đã được gỡ khỏi danh sách đã lưu.');
          } else {
            AppState.bookmarks[sentenceId] = new Date().toISOString();
            showToast('Đã lưu câu', 'Bạn có thể ôn lại câu này trong mục Câu đã lưu.');
          }
          StorageService.saveBookmarks();
          UIEngine.updateSidebarBadges();
          if (AppState.currentView === 'dictation') {
            UIEngine.updateDockDOM();
          } else {
            UIEngine.render();
          }
        },
        getMistakeSentenceIds() {
          return Object.keys(AppState.mistakes).filter(function (id) {
            return !!findSentenceMeta(id);
          });
        },
        getBookmarkSentenceIds() {
          return Object.keys(AppState.bookmarks).filter(function (id) {
            return !!findSentenceMeta(id);
          });
        },
        getDueSentenceIds() {
          const now = Date.now();
          return Object.keys(AppState.review).filter(function (id) {
            const item = AppState.review[id];
            if (!item || !item.nextReviewAt) return false;
            return new Date(item.nextReviewAt).getTime() <= now && !!findSentenceMeta(id);
          });
        },
        getCombinedReviewCount() {
          const merged = new Set([].concat(this.getMistakeSentenceIds(), this.getDueSentenceIds()));
          return merged.size;
        },
        startReviewSession(kind) {
          let ids = [];
          let title = 'Ôn tập';
          if (kind === 'mistakes') {
            ids = this.getMistakeSentenceIds();
            title = 'Ôn tập câu từng sai';
          } else if (kind === 'bookmarks') {
            ids = this.getBookmarkSentenceIds();
            title = 'Câu đã lưu';
          } else if (kind === 'due') {
            ids = this.getDueSentenceIds();
            title = 'Câu đến hạn ôn tập';
          } else if (kind === 'random') {
            title = 'Luyện tập ngẫu nhiên';
            const studiedIds = Object.keys(AppState.progress).filter(function (id) { return !!findSentenceMeta(id); });
            if (studiedIds.length > 0) {
              ids = studiedIds;
            } else {
              AppState.data.courses.forEach(function (c) {
                c.lessons.forEach(function (l) {
                  l.sentences.forEach(function (s) { ids.push(s.id); });
                });
              });
            }
            ids = ids.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 15);
          }

          const uniqueIds = Array.from(new Set(ids));
          const sentences = uniqueIds.map(function (id) {
            const meta = findSentenceMeta(id);
            return meta ? meta.sentence : null;
          }).filter(Boolean);

          if (sentences.length === 0) {
            showToast('Chưa có câu phù hợp', 'Hãy học thêm bài học hoặc đánh dấu câu cần ôn tập.', 'warning');
            return;
          }

          DictationEngine.startSession({
            mode: kind,
            title: title,
            subtitle: 'Trung tâm ôn tập',
            sentences: sentences
          });
        },
        removeMistake(sentenceId) {
          delete AppState.mistakes[sentenceId];
          StorageService.saveMistakes();
          UIEngine.updateSidebarBadges();
          UIEngine.render();
        }
      };

      /* =========================================
         11. STATISTICS ENGINE
      ========================================= */
      const StatisticsEngine = {
        getOrCreateTodayEntry() {
          const today = todayISO();
          let entry = AppState.history.find(function (h) { return h.date === today; });
          if (!entry) {
            entry = { date: today, sentences: 0, practicedIds: [], totalAccuracy: 0, accuracyCount: 0, timeSec: 0 };
            AppState.history.push(entry);
          }
          if (!Array.isArray(entry.practicedIds)) entry.practicedIds = [];
          return entry;
        },
        recordCheck(sentenceId, accuracy) {
          const entry = this.getOrCreateTodayEntry();
          if (sentenceId && entry.practicedIds.indexOf(sentenceId) === -1) {
            entry.practicedIds.push(sentenceId);
            entry.sentences = entry.practicedIds.length;
          } else if (!sentenceId) {
            entry.sentences = (entry.sentences || 0) + 1;
          }
          entry.totalAccuracy = (entry.totalAccuracy || 0) + Number(accuracy || 0);
          entry.accuracyCount = (entry.accuracyCount || 0) + 1;
          StorageService.saveHistory();
        },
        recordTime(deltaSeconds) {
          const sec = Math.floor(deltaSeconds || 0);
          if (sec <= 0) return;
          const entry = this.getOrCreateTodayEntry();
          entry.timeSec = (entry.timeSec || 0) + sec;
          StorageService.saveHistory();
        },
        getTodayPracticedCount() {
          const today = todayISO();
          const entry = AppState.history.find(function (h) { return h.date === today; });
          if (!entry) return 0;
          return Array.isArray(entry.practicedIds) && entry.practicedIds.length > 0
            ? entry.practicedIds.length
            : (entry.sentences || 0);
        },
        getDailyStreak() {
          const activeDates = new Set(
            AppState.history
              .filter(function (h) { return (h.sentences || 0) > 0; })
              .map(function (h) { return h.date; })
          );
          if (activeDates.size === 0) return 0;

          let streak = 0;
          const cursor = new Date();
          const todayStr = todayISO();
          if (!activeDates.has(todayStr)) {
            cursor.setDate(cursor.getDate() - 1);
          }
          while (true) {
            const y = cursor.getFullYear();
            const m = String(cursor.getMonth() + 1).padStart(2, '0');
            const d = String(cursor.getDate()).padStart(2, '0');
            const iso = y + '-' + m + '-' + d;
            if (activeDates.has(iso)) {
              streak++;
              cursor.setDate(cursor.getDate() - 1);
            } else {
              break;
            }
          }
          return streak;
        },
        getSummary() {
          const progressList = Object.values(AppState.progress);
          const completedSentences = progressList.filter(function (p) { return p.isCompleted; }).length;

          const accRecords = progressList.filter(function (p) { return typeof p.latestAccuracy === 'number'; });
          const avgAccuracy = accRecords.length > 0
            ? Math.round(accRecords.reduce(function (s, p) { return s + p.latestAccuracy; }, 0) / accRecords.length)
            : null;

          const firstAccRecords = progressList.filter(function (p) { return typeof p.firstAttemptAccuracy === 'number'; });
          const avgFirstAccuracy = firstAccRecords.length > 0
            ? Math.round(firstAccRecords.reduce(function (s, p) { return s + p.firstAttemptAccuracy; }, 0) / firstAccRecords.length)
            : null;

          const totalTimeSec = AppState.history.reduce(function (s, h) { return s + (h.timeSec || 0); }, 0);
          const totalReplays = progressList.reduce(function (s, p) { return s + (p.replayCount || 0); }, 0);
          const avgReplays = progressList.length > 0 ? (totalReplays / progressList.length).toFixed(1) : '0.0';

          const totalAllSentences = AppState.data.totalSentences || 0;
          const completionRate = totalAllSentences > 0 ? Math.round((completedSentences / totalAllSentences) * 100) : 0;

          return {
            streak: this.getDailyStreak(),
            completedSentences: completedSentences,
            avgAccuracy: avgAccuracy,
            avgFirstAccuracy: avgFirstAccuracy,
            totalTimeSec: totalTimeSec,
            vocabCount: Object.keys(AppState.vocabulary).length,
            avgReplays: avgReplays,
            completionRate: completionRate,
            practicedTotal: progressList.length,
            attemptsTotal: AppState.history.reduce(function (s, h) { return s + (h.accuracyCount || h.sentences || 0); }, 0),
            todayPracticed: this.getTodayPracticedCount()
          };
        },
        getLast7Days() {
          const days = [];
          const viDays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
          for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            const iso = y + '-' + m + '-' + day;
            const entry = AppState.history.find(function (h) { return h.date === iso; });
            const avgAcc = entry && entry.accuracyCount > 0 ? Math.round(entry.totalAccuracy / entry.accuracyCount) : null;
            days.push({
              date: iso,
              label: viDays[d.getDay()],
              sentences: entry ? (entry.sentences || 0) : 0,
              accuracy: avgAcc
            });
          }
          return days;
        },
        getTopWrongWords(limit) {
          const freq = {};
          Object.values(AppState.mistakes).forEach(function (m) {
            Object.entries(m.wrongWords || {}).forEach(function (pair) {
              freq[pair[0]] = (freq[pair[0]] || 0) + pair[1];
            });
          });
          return Object.entries(freq)
            .sort(function (a, b) { return b[1] - a[1]; })
            .slice(0, limit || 8);
        }
      };

      /* =========================================
         12. TIMER MANAGER
      ========================================= */
      const TimerManager = {
        interval: null,
        start() {
          this.stop();
          this.interval = setInterval(function () {
            if (AppState.currentView !== 'dictation' || AppState.session.isPaused) return;
            AppState.session.elapsedTime = (AppState.session.elapsedTime || 0) + 1;
            const el = document.getElementById('workspace-timer-value');
            if (el) el.textContent = formatDuration(AppState.session.elapsedTime);
            if (AppState.session.elapsedTime % 15 === 0) {
              StorageService.saveActiveSession();
            }
          }, 1000);
        },
        stop() {
          if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
          }
        },
        togglePause() {
          AppState.session.isPaused = !AppState.session.isPaused;
          if (AppState.session.isPaused) {
            clearTimeout(AppState.ui.autoNextTimer);
            AudioEngine.stop();
          } else {
            AudioEngine.setPlayerStatus('ready', false);
          }
          UIEngine.renderWorkspaceTopbarOnly();
          showToast(AppState.session.isPaused ? 'Đã tạm dừng' : 'Tiếp tục học', AppState.session.isPaused ? 'Bộ đếm thời gian đã tạm ngưng.' : 'Bộ đếm thời gian đã chạy lại.');
        }
      };

      /* =========================================
         13. ROUTER & SETTINGS MANAGER
      ========================================= */
      const Router = {
        navigate(view, params) {
          if (AppState.currentView === 'dictation' && view !== 'dictation') {
            clearTimeout(AppState.ui.autoNextTimer);
            AudioEngine.stop();
            TimerManager.stop();
            const deltaSec = Math.max(0, (AppState.session.elapsedTime || 0) - (AppState.session.lastRecordedTime || 0));
            StatisticsEngine.recordTime(deltaSec);
            AppState.session.lastRecordedTime = AppState.session.elapsedTime || 0;
            StorageService.flushSaveActiveSession();
            if (AppState.focusMode) {
              AppState.focusMode = false;
              document.body.classList.remove('focus-mode');
            }
          }

          if (view === 'continue') {
            const saved = StorageService.loadSavedSession();
            if (saved && Array.isArray(saved.sentenceIds) && saved.sentenceIds.length > 0) {
              const sentences = saved.sentenceIds.map(function (id) {
                const m = findSentenceMeta(id);
                return m ? m.sentence : null;
              }).filter(Boolean);
              if (sentences.length > 0) {
                DictationEngine.startSession({
                  mode: saved.mode || 'lesson',
                  title: saved.title,
                  subtitle: saved.subtitle,
                  courseId: saved.courseId,
                  lessonId: saved.lessonId,
                  sentences: sentences,
                  startIndex: saved.sentenceIndex || 0,
                  answers: saved.answers || {},
                  rawAnswersByMode: saved.rawAnswersByMode || {},
                  checked: saved.checked || {},
                  slotReveals: saved.slotReveals || {},
                  elapsedTime: saved.elapsedTime || 0
                });
                return;
              }
            }
            if (AppState.data.courses.length > 0 && AppState.data.courses[0].lessons.length > 0) {
              DictationEngine.startLesson(AppState.data.courses[0].id, AppState.data.courses[0].lessons[0].id, true);
              return;
            }
            view = 'courses';
          }

          if (view === 'saved') {
            AppState.currentView = 'review';
            AppState.reviewTab = 'bookmarks';
            UIEngine.render();
            return;
          }

          if (view === 'course-detail' && params && params.courseId) {
            AppState.currentCourse = AppState.data.courses.find(function (c) { return c.id === params.courseId; }) || null;
          }

          AppState.currentView = view;
          UIEngine.render();
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      };

      const SettingsManager = {
        applyTheme() {
          if (AppState.settings.theme === 'dark') {
            document.documentElement.classList.add('dark');
          } else {
            document.documentElement.classList.remove('dark');
          }
          const btn = document.getElementById('theme-toggle-btn');
          if (btn) {
            const iconName = AppState.settings.theme === 'dark' ? 'sun' : 'moon';
            btn.setAttribute('data-icon', iconName);
            btn.innerHTML = renderSvgIcon(iconName, { width: 18, height: 18 });
          }
        },
        toggleTheme() {
          AppState.settings.theme = AppState.settings.theme === 'dark' ? 'light' : 'dark';
          StorageService.saveSettings();
          this.applyTheme();
        },
        updateSetting(key, value) {
          AppState.settings[key] = value;
          if (key === 'autoNext' && !value) clearTimeout(AppState.ui.autoNextTimer);
          StorageService.saveSettings();
          if (key === 'theme') this.applyTheme();
          if (AppState.currentView === 'dictation') {
            if (key === 'autoNext' || key === 'showShortcuts' || key === 'showTranslation') {
              UIEngine.updateDockDOM();
              if (key === 'showTranslation') UIEngine.renderDictationStageOnly();
            } else if (key === 'rate') {
              UIEngine.updateAudioStatusDOM();
              UIEngine.updateDockDOM();
            } else if (key === 'liveFeedback') {
              UIEngine.updateAllSlotsStateDOM();
            } else if (key === 'highlightVocabulary' || key === 'revealAfterWrong') {
              UIEngine.updateFeedbackDOM();
            } else if (key === 'voiceURI') {
              UIEngine.updateAudioStatusDOM();
            } else if (key === 'strictMode' || key === 'ignoreCase') {
              UIEngine.updateAllSlotsStateDOM();
            }
          } else if (key === 'dailyGoal' && AppState.currentView === 'home') {
            UIEngine.render();
          }
        }
      };

      /* =========================================
         14. UI RENDERING FUNCTIONS
      ========================================= */
      const COURSE_COVER_THEMES = [
        { bg: '#E5F0E9', fg: '#1B5442', accent: '#28785F', icon: 'headphones' },
        { bg: '#E8EEF5', fg: '#244163', accent: '#3B6EA5', icon: 'book-open' },
        { bg: '#F4ECE1', fg: '#5E421B', accent: '#B87D2B', icon: 'compass' },
        { bg: '#ECEAEF', fg: '#3E3654', accent: '#6B5B95', icon: 'layers' }
      ];

      const UIEngine = {
        getCourseStats(course) {
          let completed = 0;
          course.lessons.forEach(function (lesson) {
            lesson.sentences.forEach(function (s) {
              if (AppState.progress[s.id] && AppState.progress[s.id].isCompleted) completed++;
            });
          });
          const pct = course.totalSentences > 0 ? Math.round((completed / course.totalSentences) * 100) : 0;
          let status = 'Chưa học';
          if (completed > 0 && completed < course.totalSentences) status = 'Đang học';
          if (course.totalSentences > 0 && completed >= course.totalSentences) status = 'Hoàn thành';
          return { completed: completed, total: course.totalSentences, pct: pct, status: status };
        },
        getLessonStats(lesson) {
          let completed = 0;
          lesson.sentences.forEach(function (s) {
            if (AppState.progress[s.id] && AppState.progress[s.id].isCompleted) completed++;
          });
          const pct = lesson.totalSentences > 0 ? Math.round((completed / lesson.totalSentences) * 100) : 0;
          let status = 'unstarted';
          if (completed > 0 && completed < lesson.totalSentences) status = 'learning';
          if (lesson.totalSentences > 0 && completed >= lesson.totalSentences) status = 'completed';
          return { completed: completed, total: lesson.totalSentences, pct: pct, status: status };
        },
        updateSidebarBadges() {
          const summary = StatisticsEngine.getSummary();
          const streakEl = document.getElementById('header-streak-text');
          if (streakEl) streakEl.textContent = summary.streak + ' ngày';

          const cEl = document.getElementById('nav-count-courses');
          if (cEl) cEl.textContent = AppState.data.totalCourses || '';

          const revTotal = ReviewEngine.getCombinedReviewCount();
          const rEl = document.getElementById('nav-count-review');
          if (rEl) rEl.textContent = revTotal > 0 ? revTotal : '';

          const savedCount = ReviewEngine.getBookmarkSentenceIds().length;
          const sEl = document.getElementById('nav-count-saved');
          if (sEl) sEl.textContent = savedCount > 0 ? savedCount : '';

          const vocabCount = Object.keys(AppState.vocabulary).length;
          const vEl = document.getElementById('nav-count-vocab');
          if (vEl) vEl.textContent = vocabCount > 0 ? vocabCount : '';

          const dotEl = document.getElementById('sidebar-status-dot');
          if (dotEl) {
            dotEl.classList.remove('syncing', 'error');
            if (AppState.data.source === 'cache' || AppState.data.source === 'loading') {
              dotEl.classList.add('syncing');
            } else if (AppState.data.source === 'error') {
              dotEl.classList.add('error');
            }
          }

          const srcEl = document.getElementById('sidebar-data-source');
          const sumEl = document.getElementById('sidebar-data-summary');
          const timeEl = document.getElementById('sidebar-sync-time');
          if (srcEl) {
            srcEl.textContent = AppState.data.source === 'github'
              ? 'Đã đồng bộ'
              : AppState.data.source === 'gas'
              ? 'Đã đồng bộ'
              : AppState.data.source === 'cache'
              ? 'Đang sử dụng dữ liệu cache'
              : AppState.data.source === 'error'
              ? 'Mất kết nối dữ liệu'
              : AppState.data.source === 'loading'
              ? 'Đang tải dữ liệu...'
              : 'Dữ liệu mẫu xem trước';
          }
          if (sumEl) {
            sumEl.textContent = (AppState.data.totalCourses || 0) + ' khóa học · ' + (AppState.data.totalSentences || 0) + ' câu';
          }
          if (timeEl) {
            timeEl.textContent = AppState.data.lastSyncAt
              ? 'Cập nhật: ' + new Date(AppState.data.lastSyncAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
              : '';
          }
        },
        updateNavActiveStates() {
          const view = AppState.currentView;
          const sidebar = document.getElementById('sidebar');
          const main = document.getElementById('main-content');

          if (view === 'dictation') {
            sidebar.classList.add('hidden-mode');
            main.classList.add('workspace-mode');
          } else {
            sidebar.classList.remove('hidden-mode');
            main.classList.remove('workspace-mode');
          }

          if (AppState.settings.sidebarCollapsed) {
            sidebar.classList.add('collapsed');
          } else {
            sidebar.classList.remove('collapsed');
          }

          document.querySelectorAll('.nav-item, .mobile-nav-btn').forEach(function (btn) {
            const route = btn.getAttribute('data-route');
            const isActive = (route === view) ||
              (route === 'courses' && view === 'course-detail') ||
              (route === 'review' && view === 'review' && AppState.reviewTab !== 'bookmarks') ||
              (route === 'saved' && view === 'review' && AppState.reviewTab === 'bookmarks');
            btn.classList.toggle('active', isActive);
          });
        },
        render() {
          this.updateSidebarBadges();
          this.updateNavActiveStates();

          const root = document.getElementById('view-root');
          if (!root) return;

          if (AppState.data.source === 'error' && AppState.data.courses.length === 0) {
            root.className = 'container';
            root.innerHTML = this.renderEmptyOrErrorState(
              '	Không thể tải dữ liệu bài học',
              AppState.data.error || 'Vui lòng thử lại sau.',
              'Tải lại dữ liệu',
              'refresh-data'
            );
            refreshIcons();
            return;
          }

          if (AppState.data.source !== 'loading' && AppState.data.courses.length === 0) {
            root.className = 'container';
            root.innerHTML = this.renderEmptyOrErrorState(
              'Chưa có dữ liệu bài học',
              'Hiện chưa có dữ liệu hợp lệ. Vui lòng thử lại sau.',
              'Làm mới dữ liệu',
              'refresh-data'
            );
            refreshIcons();
            return;
          }

          root.className = AppState.currentView === 'dictation' ? 'container-wide' : 'container';

          switch (AppState.currentView) {
            case 'home': root.innerHTML = this.renderHome(); break;
            case 'courses': root.innerHTML = this.renderCourses(); break;
            case 'course-detail': root.innerHTML = this.renderCourseDetail(); break;
            case 'custom-practice': root.innerHTML = this.renderCustomPractice(); break;
            case 'dictation': root.innerHTML = this.renderDictation(); break;
            case 'results': root.innerHTML = this.renderResults(); break;
            case 'review': root.innerHTML = this.renderReview(); break;
            case 'vocabulary': root.innerHTML = this.renderVocabulary(); break;
            case 'flashcards': root.innerHTML = this.renderFlashcards(); break;
            case 'statistics': root.innerHTML = this.renderStatistics(); break;
            case 'settings': root.innerHTML = this.renderSettingsView(); break;
            default: root.innerHTML = this.renderHome();
          }

          if (AppState.currentView === 'dictation') {
            this.bindDictationInputEvents();
          }
          refreshIcons();
        },
        renderEmptyOrErrorState(title, desc, btnLabel, actionName) {
          return '<div class="card" style="text-align:center;padding:48px 24px;max-width:560px;margin:32px auto">' +
            '<div style="width:48px;height:48px;border-radius:14px;background:var(--soft);color:var(--p);display:inline-flex;align-items:center;justify-content:center;margin-bottom:14px">' +
              renderSvgIcon('inbox', { width: 24, height: 24 }) +
            '</div>' +
            '<h2 style="font-size:20px;margin-bottom:8px">' + escapeHtml(title) + '</h2>' +
            '<p style="color:var(--muted);font-size:14px;margin-bottom:20px">' + escapeHtml(desc) + '</p>' +
            (btnLabel ? '<button class="btn btn-primary" data-empty-action="' + escapeHtml(actionName || '') + '">' + escapeHtml(btnLabel) + '</button>' : '') +
          '</div>';
        },
        renderCourseCardHTML(course) {
          const stats = this.getCourseStats(course);
          const themeIdx = hashString(course.name) % COURSE_COVER_THEMES.length;
          const theme = COURSE_COVER_THEMES[themeIdx];
          const level = extractCourseLevel(course.name);
          const isDark = AppState.settings.theme === 'dark';
          const coverBg = isDark ? 'var(--surface-subtle)' : theme.bg;
          const coverFg = isDark ? 'var(--ink)' : theme.fg;
          const btnText = stats.completed > 0 ? 'Tiếp tục' : 'Bắt đầu';

          return '<article class="course-card" data-course-id="' + escapeHtml(course.id) + '">' +
            '<div class="course-cover" style="background:' + coverBg + ';color:' + coverFg + '">' +
              (level ? '<span class="course-level-badge">' + escapeHtml(level) + '</span>' : '<span></span>') +
              '<div class="course-cover-title">' + escapeHtml(course.name) + '</div>' +
              renderSvgIcon(theme.icon, { width: 78, height: 78, className: 'course-cover-pattern', style: 'color:' + theme.accent }) +
            '</div>' +
            '<div class="course-body">' +
              '<div class="meta-line tabular-nums">' +
                '<span>' + course.totalLessons + ' bài học</span>' +
                '<span aria-hidden="true">·</span>' +
                '<span>' + course.totalSentences + ' câu</span>' +
                '<span aria-hidden="true">·</span>' +
                '<span>' + stats.status + '</span>' +
              '</div>' +
              '<div>' +
                '<div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px">' +
                  '<span style="color:var(--muted)">Tiến độ</span>' +
                  '<span class="tabular-nums" style="font-weight:600">' + stats.pct + '% hoàn thành</span>' +
                '</div>' +
                '<div class="bar"><i style="width:' + stats.pct + '%"></i></div>' +
              '</div>' +
              '<div class="course-footer">' +
                '<span class="tabular-nums" style="font-size:12px;color:var(--muted)">' + stats.completed + '/' + stats.total + ' câu</span>' +
                '<button class="btn btn-outline-primary btn-sm" data-open-course="' + escapeHtml(course.id) + '">' + btnText + '</button>' +
              '</div>' +
            '</div>' +
          '</article>';
        },
        renderHome() {
          const summary = StatisticsEngine.getSummary();
          const savedSession = StorageService.loadSavedSession();
          const dailyGoal = Math.max(5, Number(AppState.settings.dailyGoal || 20));
          const goalPct = Math.min(100, Math.round((summary.todayPracticed / dailyGoal) * 100));
          let continueBlock = '';

          if (savedSession && savedSession.courseId && savedSession.lessonId) {
            const c = AppState.data.courses.find(function (x) { return x.id === savedSession.courseId; });
            const l = c ? c.lessons.find(function (x) { return x.id === savedSession.lessonId; }) : null;
            if (c && l) {
              const lStats = this.getLessonStats(l);
              continueBlock =
                '<div class="hero-continue-panel">' +
                  '<div style="min-width:0;flex:1">' +
                    '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:#A9CBB9;margin-bottom:4px">Tiếp tục bài học gần nhất</div>' +
                    '<div style="font-family:var(--font-display);font-size:17px;font-weight:600;color:#FFFFFF">' + escapeHtml(l.name) + '</div>' +
                    '<div class="meta-line tabular-nums" style="margin-top:4px;color:rgba(255,255,255,0.84)">' +
                      '<span>' + escapeHtml(c.name) + '</span>' +
                      '<span aria-hidden="true">·</span>' +
                      '<span>' + lStats.completed + '/' + lStats.total + ' câu hoàn thành</span>' +
                    '</div>' +
                    '<div class="bar" style="margin-top:8px;background:rgba(255,255,255,0.22)"><i style="width:' + lStats.pct + '%;background:#87C9AC"></i></div>' +
                  '</div>' +
                  '<button class="btn btn-primary btn-sm" data-route="continue">' +
                    renderSvgIcon('play', { width: 15, height: 15 }) +
                    '<span>Tiếp tục học</span>' +
                  '</button>' +
                '</div>';
            }
          }

          if (!continueBlock) {
            continueBlock =
              '<div class="hero-continue-panel">' +
                '<div style="flex:1;min-width:0">' +
                  '<div style="font-size:14px;font-weight:600;color:#FFFFFF">Bắt đầu hành trình nghe chép chính tả</div>' +
                  '<div style="font-size:13px;color:rgba(255,255,255,0.82);margin-top:3px">Chọn một khóa học phù hợp hoặc tạo bài luyện tùy chỉnh.</div>' +
                '</div>' +
                '<button class="btn btn-primary btn-sm" data-route="courses">' +
                  renderSvgIcon('compass', { width: 15, height: 15 }) +
                  '<span>Khám phá khóa học</span>' +
                '</button>' +
              '</div>';
          }

          const previewCourses = AppState.data.courses.slice(0, 4).map(function (c) {
            return UIEngine.renderCourseCardHTML(c);
          }).join('');

          const revTotal = ReviewEngine.getCombinedReviewCount();
          const accDisplay = summary.avgAccuracy !== null ? summary.avgAccuracy + '%' : '—';
          const firstAccSub = summary.avgFirstAccuracy !== null
            ? 'Đúng lần đầu TB: ' + summary.avgFirstAccuracy + '%'
            : 'Chưa có câu kiểm tra';

          return '' +
            '<section class="hero-grid">' +
              '<div class="hero">' +
                '<div>' +
                  '<div class="hero-kicker">Không gian học tập cá nhân</div>' +
                  '<h1>Chào mừng trở lại!</h1>' +
                  '<p class="hero-desc">Luyện nghe chép chính tả đều đặn mỗi ngày giúp nâng cao phản xạ ngôn ngữ và độ chính xác.</p>' +
                '</div>' +
                '<div class="hero-goal-row">' +
                  '<div style="flex:1;min-width:0">' +
                    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">' +
                      '<span style="font-weight:600">Mục tiêu hôm nay</span>' +
                      '<span class="tabular-nums">' + summary.todayPracticed + ' / ' + dailyGoal + ' câu (' + goalPct + '%)</span>' +
                    '</div>' +
                    '<div class="bar" style="background:rgba(255,255,255,0.18)"><i style="width:' + goalPct + '%;background:#A1DFC4"></i></div>' +
                  '</div>' +
                  '<div style="display:inline-flex;gap:4px">' +
                    '<button id="daily-goal-dec" class="icon-btn" style="width:28px;height:28px;color:#FFFFFF" title="Giảm mục tiêu 5 câu">-</button>' +
                    '<button id="daily-goal-inc" class="icon-btn" style="width:28px;height:28px;color:#FFFFFF" title="Tăng mục tiêu 5 câu">+</button>' +
                  '</div>' +
                '</div>' +
                continueBlock +
              '</div>' +
              '<div class="kpi-grid-2x2">' +
                '<div class="kpi-card">' +
                  '<div class="kpi-top"><span class="kpi-label">Chuỗi học liên tiếp</span><span class="kpi-icon">' + renderSvgIcon('flame', { width: 17, height: 17 }) + '</span></div>' +
                  '<div class="kpi-value tabular-nums">' + summary.streak + ' ngày</div>' +
                  '<div class="kpi-sub">Hôm nay đã luyện ' + summary.todayPracticed + ' câu</div>' +
                '</div>' +
                '<div class="kpi-card">' +
                  '<div class="kpi-top"><span class="kpi-label">Độ chính xác TB</span><span class="kpi-icon">' + renderSvgIcon('target', { width: 17, height: 17 }) + '</span></div>' +
                  '<div class="kpi-value tabular-nums">' + accDisplay + '</div>' +
                  '<div class="kpi-sub">' + firstAccSub + '</div>' +
                '</div>' +
                '<div class="kpi-card">' +
                  '<div class="kpi-top"><span class="kpi-label">Câu đã hoàn thành</span><span class="kpi-icon">' + renderSvgIcon('check-square', { width: 17, height: 17 }) + '</span></div>' +
                  '<div class="kpi-value tabular-nums">' + summary.completedSentences + '</div>' +
                  '<div class="kpi-sub">Trên tổng ' + (AppState.data.totalSentences || 0) + ' câu</div>' +
                '</div>' +
                '<div class="kpi-card">' +
                  '<div class="kpi-top"><span class="kpi-label">Thời gian & Ôn tập</span><span class="kpi-icon">' + renderSvgIcon('clock', { width: 17, height: 17 }) + '</span></div>' +
                  '<div class="kpi-value tabular-nums">' + formatHoursMinutes(summary.totalTimeSec) + '</div>' +
                  '<div class="kpi-sub">' + (revTotal > 0 ? revTotal + ' câu cần ôn lại' : 'Không có câu tồn đọng') + '</div>' +
                '</div>' +
              '</div>' +
            '</section>' +
            '<section>' +
              '<div class="section-header">' +
                '<div>' +
                  '<h2 class="section-title">Khóa học của bạn</h2>' +
                  '<p class="section-subtitle">Chọn khóa học để xem toàn bộ danh sách bài nghe</p>' +
                '</div>' +
                '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
                  '<button class="btn btn-soft btn-sm" data-route="custom-practice">' + renderSvgIcon('compass', { width: 15, height: 15 }) + '<span>Luyện tùy chỉnh</span></button>' +
                  '<button class="btn btn-outline btn-sm" data-route="courses">Xem tất cả</button>' +
                '</div>' +
              '</div>' +
              '<div class="course-grid">' + previewCourses + '</div>' +
            '</section>';
        },
        renderCourses() {
          const q = (AppState.courseSearch || '').trim().toLowerCase();
          const filtered = AppState.data.courses.filter(function (c) {
            if (!q) return true;
            return c.name.toLowerCase().indexOf(q) !== -1 ||
              c.lessons.some(function (l) { return l.name.toLowerCase().indexOf(q) !== -1; });
          });

          const cards = filtered.map(function (c) {
            return UIEngine.renderCourseCardHTML(c);
          }).join('');

          return '' +
            '<div class="section-header" style="flex-wrap:wrap">' +
              '<div>' +
                '<h1 style="font-size:26px;font-weight:700">Thư viện khóa học</h1>' +
                '<p class="section-subtitle tabular-nums">' + AppState.data.totalCourses + ' khóa học · ' + AppState.data.totalLessons + ' bài học · ' + AppState.data.totalSentences + ' câu</p>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:10px">' +
                '<input id="courses-filter-input" class="text-input" type="search" placeholder="Lọc theo tên khóa học..." value="' + escapeHtml(AppState.courseSearch || '') + '" style="min-width:240px" />' +
              '</div>' +
            '</div>' +
            (filtered.length > 0
              ? '<div class="course-grid">' + cards + '</div>'
              : this.renderEmptyOrErrorState('Không tìm thấy khóa học', 'Không có khóa học nào khớp với từ khóa "' + (AppState.courseSearch || '') + '".', 'Xóa bộ lọc', 'clear-course-search'));
        },
        renderCourseDetail() {
          const course = AppState.currentCourse || AppState.data.courses[0];
          if (!course) return this.renderCourses();
          AppState.currentCourse = course;

          const cStats = this.getCourseStats(course);
          const q = (AppState.lessonSearch || '').trim().toLowerCase();
          const filter = AppState.courseFilter || 'all';
          const sort = AppState.courseSort || 'sheet';

          let lessons = course.lessons.map(function (l, idx) {
            return { lesson: l, origIdx: idx, stats: UIEngine.getLessonStats(l) };
          });

          if (q) {
            lessons = lessons.filter(function (item) {
              return item.lesson.name.toLowerCase().indexOf(q) !== -1;
            });
          }
          if (filter !== 'all') {
            lessons = lessons.filter(function (item) {
              return item.stats.status === filter;
            });
          }
          if (sort === 'progress') {
            lessons.sort(function (a, b) { return b.stats.pct - a.stats.pct; });
          }

          const rowsHtml = lessons.map(function (item) {
            const numStr = String(item.origIdx + 1).padStart(2, '0');
            const isDone = item.stats.status === 'completed';
            const btnLabel = isDone ? 'Làm lại' : item.stats.completed > 0 ? 'Tiếp tục' : 'Bắt đầu';
            const resumeFlag = !isDone;
            return '<div class="lesson-row">' +
              '<div class="lesson-index ' + (isDone ? 'done' : '') + '">' + numStr + '</div>' +
              '<div class="lesson-info">' +
                '<div class="lesson-title">' + escapeHtml(item.lesson.name) + '</div>' +
                '<div class="meta-line tabular-nums" style="margin-top:4px">' +
                  '<span>' + item.stats.completed + '/' + item.stats.total + ' câu hoàn thành</span>' +
                  '<span aria-hidden="true">·</span>' +
                  '<span>' + item.stats.pct + '%</span>' +
                '</div>' +
              '</div>' +
              '<div style="width:120px;display:none" class="md-progress">' +
                '<div class="bar"><i style="width:' + item.stats.pct + '%"></i></div>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0">' +
                '<button class="btn ' + (isDone ? 'btn-outline' : 'btn-primary') + ' btn-sm" data-start-lesson="' + escapeHtml(course.id) + '|' + escapeHtml(item.lesson.id) + '|' + (resumeFlag ? '1' : '0') + '">' + btnLabel + '</button>' +
              '</div>' +
            '</div>';
          }).join('');

          return '' +
            '<div style="margin-bottom:20px">' +
              '<div class="meta-line" style="margin-bottom:10px">' +
                '<button style="color:var(--muted);padding:0;font-weight:500" data-route="home">Trang chủ</button>' +
                '<span>/</span>' +
                '<button style="color:var(--muted);padding:0;font-weight:500" data-route="courses">Khóa học</button>' +
                '<span>/</span>' +
                '<span style="color:var(--ink);font-weight:600">' + escapeHtml(course.name) + '</span>' +
              '</div>' +
              '<div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:24px;flex-wrap:wrap">' +
                '<div>' +
                  '<h1 style="font-size:26px;font-weight:700">' + escapeHtml(course.name) + '</h1>' +
                  '<div class="meta-line tabular-nums" style="margin-top:6px">' +
                    '<span>' + course.totalLessons + ' bài học</span>' +
                    '<span aria-hidden="true">·</span>' +
                    '<span>' + course.totalSentences + ' câu</span>' +
                    '<span aria-hidden="true">·</span>' +
                    '<span>' + cStats.completed + '/' + cStats.total + ' câu hoàn thành</span>' +
                  '</div>' +
                '</div>' +
                '<div style="min-width:240px;flex:0 1 300px">' +
                  '<div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px">' +
                    '<span style="color:var(--muted)">Tiến độ khóa học</span>' +
                    '<strong class="tabular-nums">' + cStats.pct + '%</strong>' +
                  '</div>' +
                  '<div class="bar"><i style="width:' + cStats.pct + '%"></i></div>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px">' +
              '<div class="segmented" role="tablist">' +
                '<button class="segmented-btn ' + (filter === 'all' ? 'active' : '') + '" data-lesson-filter="all">Tất cả</button>' +
                '<button class="segmented-btn ' + (filter === 'unstarted' ? 'active' : '') + '" data-lesson-filter="unstarted">Chưa học</button>' +
                '<button class="segmented-btn ' + (filter === 'learning' ? 'active' : '') + '" data-lesson-filter="learning">Đang học</button>' +
                '<button class="segmented-btn ' + (filter === 'completed' ? 'active' : '') + '" data-lesson-filter="completed">Đã hoàn thành</button>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
                '<input id="lesson-search-input" class="text-input" type="search" placeholder="Tìm kiếm bài học..." value="' + escapeHtml(AppState.lessonSearch || '') + '" style="width:220px" />' +
                '<select id="lesson-sort-select" class="select-input">' +
                  '<option value="sheet" ' + (sort === 'sheet' ? 'selected' : '') + '>Thứ tự bài học</option>' +
                  '<option value="progress" ' + (sort === 'progress' ? 'selected' : '') + '>Theo tiến độ</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            (lessons.length > 0
              ? '<div class="lesson-list">' + rowsHtml + '</div>'
              : this.renderEmptyOrErrorState('Không có bài học phù hợp', 'Thử đổi bộ lọc hoặc xóa từ khóa tìm kiếm.', 'Hiện tất cả bài học', 'clear-lesson-filter'));
        },
        getCustomPracticePool(cfg) {
          const cId = cfg.courseId || 'all';
          const source = cfg.source || 'unlearned';
          const mistakeSet = new Set(ReviewEngine.getMistakeSentenceIds());
          const dueSet = new Set(ReviewEngine.getDueSentenceIds());
          const bmSet = new Set(ReviewEngine.getBookmarkSentenceIds());
          const pool = [];

          AppState.data.courses.forEach(function (c) {
            if (cId !== 'all' && c.id !== cId) return;
            c.lessons.forEach(function (l) {
              l.sentences.forEach(function (s) {
                const prog = AppState.progress[s.id];
                if (source === 'unlearned' && prog && prog.isCompleted) return;
                if (source === 'mistakes' && !mistakeSet.has(s.id)) return;
                if (source === 'due' && !dueSet.has(s.id)) return;
                if (source === 'bookmarks' && !bmSet.has(s.id)) return;
                pool.push(s);
              });
            });
          });
          return pool;
        },
        renderCustomPractice() {
          const cfg = AppState.customPracticeConfig;
          const pool = this.getCustomPracticePool(cfg);
          const selectedCount = Math.min(pool.length, Math.max(5, Number(cfg.count || 15)));
          const courseOpts = AppState.data.courses.map(function (c) {
            return '<option value="' + escapeHtml(c.id) + '" ' + (cfg.courseId === c.id ? 'selected' : '') + '>' + escapeHtml(c.name) + ' (' + c.totalSentences + ' câu)</option>';
          }).join('');

          return '' +
            '<div class="section-header">' +
              '<div>' +
                '<h1 style="font-size:26px;font-weight:700">Luyện tập tùy chỉnh</h1>' +
                '<p class="section-subtitle">Lọc nhanh câu hỏi theo khóa học, trạng thái và số lượng bạn muốn ôn trong phiên này</p>' +
              '</div>' +
            '</div>' +
            '<div class="card" style="max-width:740px;display:flex;flex-direction:column;gap:16px">' +
              '<div class="setting-row">' +
                '<div><div class="setting-title">Khóa học nguồn</div><div class="setting-desc">Chọn toàn bộ hoặc giới hạn trong một khóa học</div></div>' +
                '<select id="cp-course-select" class="select-input" style="max-width:280px">' +
                  '<option value="all" ' + (cfg.courseId === 'all' ? 'selected' : '') + '>Tất cả khóa học</option>' + courseOpts +
                '</select>' +
              '</div>' +
              '<div class="setting-row">' +
                '<div><div class="setting-title">Nhóm câu hỏi</div><div class="setting-desc">Ưu tiên câu chưa hoàn thành, câu từng sai hoặc đến hạn ôn</div></div>' +
                '<select id="cp-source-select" class="select-input" style="max-width:280px">' +
                  '<option value="unlearned" ' + (cfg.source === 'unlearned' ? 'selected' : '') + '>Câu chưa hoàn thành</option>' +
                  '<option value="mistakes" ' + (cfg.source === 'mistakes' ? 'selected' : '') + '>Câu từng sai</option>' +
                  '<option value="due" ' + (cfg.source === 'due' ? 'selected' : '') + '>Đến hạn ôn tập</option>' +
                  '<option value="bookmarks" ' + (cfg.source === 'bookmarks' ? 'selected' : '') + '>Câu đã lưu</option>' +
                  '<option value="all" ' + (cfg.source === 'all' ? 'selected' : '') + '>Tất cả câu</option>' +
                '</select>' +
              '</div>' +
              '<div class="setting-row">' +
                '<div><div class="setting-title">Số lượng câu tối đa: <span id="cp-count-label" class="mono">' + cfg.count + ' câu</span></div><div class="setting-desc">Từ 5 đến 100 câu mỗi phiên</div></div>' +
                '<input id="cp-count-range" type="range" min="5" max="100" step="5" value="' + cfg.count + '" style="width:180px;accent-color:var(--p)" />' +
              '</div>' +
              '<div class="setting-row">' +
                '<div><div class="setting-title">Xáo trộn thứ tự câu</div><div class="setting-desc">Trộn ngẫu nhiên để luyện phản xạ nghe tự nhiên hơn</div></div>' +
                '<label class="switch"><input id="cp-shuffle-toggle" type="checkbox" ' + (cfg.shuffle ? 'checked' : '') + ' /><span class="switch-slider"></span></label>' +
              '</div>' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding-top:12px;border-top:1px solid var(--line)">' +
                '<div class="meta-line tabular-nums">Tìm thấy <strong>' + pool.length + '</strong> câu phù hợp · Phiên mới sẽ lấy <strong>' + selectedCount + '</strong> câu</div>' +
                '<button id="cp-start-btn" class="btn btn-primary" ' + (pool.length === 0 ? 'disabled style="opacity:0.5;cursor:not-allowed"' : '') + '>' +
                  renderSvgIcon('play', { width: 16, height: 16 }) +
                  '<span>Bắt đầu luyện tập</span>' +
                '</button>' +
              '</div>' +
            '</div>';
        },
        renderWorkspaceTopbarHTML() {
          const s = AppState.session;
          const keys = Array.from(new Set(s.sentences.map(function (x) { return x.groupId || x.id; })));
          const current = DictationEngine.getCurrentSentence();
          const total = keys.length;
          const currentNum = current ? keys.indexOf(current.groupId || current.id) + 1 : 0;
          const doneCount = Object.values(s.checked).filter(function (c) { return c.result && c.result.isPerfect; }).length;
          const pct = total > 0 ? Math.round((currentNum / total) * 100) : 0;
          const backLabel = s.subtitle || 'Khóa học';

          return '<div class="workspace-topbar">' +
            '<div class="workspace-top-left">' +
              '<button id="ws-back-btn" class="btn btn-outline btn-sm">' +
                renderSvgIcon('arrow-left', { width: 15, height: 15 }) +
                '<span style="max-width:150px;overflow:hidden;text-overflow:ellipsis">' + escapeHtml(backLabel) + '</span>' +
              '</button>' +
              '<button id="ws-drawer-btn" class="icon-btn" title="Danh sách câu hỏi" aria-label="Mở danh sách câu hỏi">' +
                renderSvgIcon('list', { width: 18, height: 18 }) +
              '</button>' +
            '</div>' +
            '<div class="workspace-top-center">' +
              '<div style="min-width:0">' +
                '<div class="workspace-breadcrumb">Trang chủ / ' + escapeHtml(backLabel) + ' / ' + escapeHtml(s.title) + '</div>' +
                '<div class="workspace-lesson-name">' + escapeHtml(s.title) + '</div>' +
              '</div>' +
              '<div class="workspace-counter-block">' +
                '<div class="workspace-counter-text tabular-nums">' +
                  '<span><strong>' + (groupIndices().length > 1 ? 'Nhóm ' : 'Mục ') + currentNum + '</strong> / ' + total + '</span>' +
                  '<span>Đã làm ' + doneCount + ' câu</span>' +
                '</div>' +
                '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
              '</div>' +
            '</div>' +
            '<div class="workspace-top-right">' +
              '<div class="timer-chip ' + (s.isPaused ? 'paused' : '') + '">' +
                renderSvgIcon('clock', { width: 15, height: 15 }) +
                '<span id="workspace-timer-value">' + formatDuration(s.elapsedTime) + '</span>' +
              '</div>' +
              '<button id="ws-pause-btn" class="icon-btn" title="' + (s.isPaused ? 'Tiếp tục (Alt+P)' : 'Tạm dừng (Alt+P)') + '">' +
                renderSvgIcon(s.isPaused ? 'play' : 'pause', { width: 17, height: 17 }) +
              '</button>' +
              '<button id="ws-quick-settings-btn" class="icon-btn" title="Cài đặt âm thanh & luyện tập">' +
                renderSvgIcon('sliders-horizontal', { width: 17, height: 17 }) +
              '</button>' +
              '<button id="ws-shortcuts-btn" class="icon-btn" title="Xem phím tắt">' +
                renderSvgIcon('keyboard', { width: 17, height: 17 }) +
              '</button>' +
              '<button id="ws-focus-btn" class="icon-btn ' + (AppState.focusMode ? 'active' : '') + '" title="Chế độ tập trung (Alt+F)">' +
                renderSvgIcon(AppState.focusMode ? 'minimize-2' : 'maximize-2', { width: 17, height: 17 }) +
              '</button>' +
            '</div>' +
          '</div>';
        },
        renderWorkspaceTopbarOnly() {
          const holder = document.getElementById('ws-topbar-holder');
          if (holder) {
            holder.innerHTML = this.renderWorkspaceTopbarHTML();
            refreshIcons();
          }
        },
        buildFeedbackHTML(sentence) {
          if (!sentence) return '';
          const checkedInfo = AppState.session.checked[sentence.id] || {};
          if (!checkedInfo.result && !checkedInfo.revealed) return '';

          const res = checkedInfo.result;
          const diff = DictationEngine.getDifficulty();
          const showTrans = !!AppState.settings.showTranslation && diff !== 'blind';
          const targetTokens = AnswerEngine.tokenizeDisplay(sentence.english);
          const vocabSet = AppState.settings.highlightVocabulary
            ? VocabularyEngine.findTokenRanges(targetTokens, sentence.vocab)
            : new Set();

          const answerTokensHtml = VocabularyEngine.renderTokensWithContinuousHighlight(targetTokens, vocabSet);

          let vocabStripHtml = '';
          if (sentence.vocab && sentence.vocab.length > 0) {
            const btns = sentence.vocab.map(function (phrase) {
              const gloss = splitVocabGloss(phrase);
              const saved = VocabularyEngine.isSaved(sentence.id, phrase);
              return '<div class="vocab-chip-group">' +
                '<button class="vocab-chip-speak" data-speak-word="' + escapeHtml(phrase) + '" title="Phát âm: ' + escapeHtml(gloss.en) + '">' +
                  renderSvgIcon('volume-2', { width: 14, height: 14 }) +
                  '<span>' + escapeHtml(gloss.en) + '</span>' +
                  (gloss.vi ? '<span class="vocab-chip-gloss">: ' + escapeHtml(gloss.vi) + '</span>' : '') +
                '</button>' +
                '<button class="vocab-chip-save" data-save-vocab="' + escapeHtml(phrase) + '" title="' + (saved ? 'Đã lưu · Bấm để bỏ lưu' : 'Lưu vào sổ tay từ vựng') + '" aria-label="' + (saved ? 'Bỏ lưu ' : 'Lưu ') + escapeHtml(gloss.en) + '">' +
                  renderSvgIcon(saved ? 'bookmark-check' : 'plus', { width: 14, height: 14 }) +
                '</button>' +
              '</div>';
            }).join('');
            vocabStripHtml = '<div class="vocab-strip"><span class="label-caps" style="color:var(--muted);margin-right:4px">KEY VOCABULARY:</span>' + btns + '</div>';
          }

          // State 3: Revealed Answer
          if (checkedInfo.revealed) {
            return '<div class="feedback-panel">' +
              '<div class="feedback-header">' +
                '<span class="feedback-status" style="color:var(--muted)">' + renderSvgIcon('eye', { width: 16, height: 16 }) + 'Đã xem đáp án</span>' +
                '<button class="btn btn-outline btn-sm" id="fb-speak-sentence">' +
                  renderSvgIcon('volume-2', { width: 15, height: 15 }) + '<span>Nghe lại câu</span>' +
                '</button>' +
              '</div>' +
              '<div>' +
                '<div class="diff-row-label">Đáp án</div>' +
                '<div class="answer-sentence">' + answerTokensHtml + '</div>' +
              '</div>' +
              (sentence.vietnamese ? '<div class="feedback-vi-text">' + escapeHtml(sentence.vietnamese) + '</div>' : '') +
              '<div style="font-size:12.5px;color:var(--muted)">Câu này sẽ được đưa vào danh sách ôn tập.</div>' +
              vocabStripHtml +
            '</div>';
          }

          // State 1: Correct 100%
          if (res && res.isPerfect) {
            return '<div class="feedback-panel">' +
              '<div class="feedback-header">' +
                '<span class="feedback-status ok">' + renderSvgIcon('check-circle-2', { width: 17, height: 17 }) + 'Chính xác 100% (' + res.correctCount + '/' + res.totalWords + ' từ)</span>' +
                '<button class="btn btn-outline btn-sm" id="fb-speak-sentence">' +
                  renderSvgIcon('volume-2', { width: 15, height: 15 }) + '<span>Nghe lại câu</span>' +
                '</button>' +
              '</div>' +
              '<div class="answer-sentence">' + answerTokensHtml + '</div>' +
              (sentence.vietnamese && !showTrans ? '<div class="feedback-vi-text">' + escapeHtml(sentence.vietnamese) + '</div>' : '') +
              vocabStripHtml +
            '</div>';
          }

          // State 2: Incorrect (< 100%)
          let diffSectionHtml = '';
          if (res && res.ops) {
            const diffTokensHtml = res.ops.map(function (op) {
              const isVocab = op.targetIdx >= 0 && vocabSet.has(op.targetIdx);
              if (op.type === 'match') {
                return '<span class="diff-token match ' + (isVocab ? 'vocab-highlight' : '') + '" data-speak-word="' + escapeHtml(AnswerEngine.stripPunct(op.expected)) + '" title="Bấm để nghe từ này">' + escapeHtml(op.expected) + '</span>';
              }
              if (op.type === 'spelling' || op.type === 'sub') {
                return '<span class="diff-token ' + op.type + '">' +
                  '<span class="diff-typed-strike">' + escapeHtml(op.typed) + '</span>' +
                  (AppState.settings.revealAfterWrong ? '<span data-speak-word="' + escapeHtml(AnswerEngine.stripPunct(op.expected)) + '">' + escapeHtml(op.expected) + '</span>' : '') +
                '</span>';
              }
              if (op.type === 'missing') {
                return AppState.settings.revealAfterWrong
                  ? '<span class="diff-token missing" data-speak-word="' + escapeHtml(AnswerEngine.stripPunct(op.expected)) + '" title="Thiếu từ · Bấm để nghe">' + escapeHtml(op.expected) + '</span>'
                  : '<span class="diff-token missing" title="Thiếu từ">___</span>';
              }
              return '<span class="diff-token extra diff-typed-strike" title="Từ thừa">' + escapeHtml(op.typed) + '</span>';
            }).join('');
            diffSectionHtml =
              '<div>' +
                '<div class="diff-row-label">So sánh bài làm</div>' +
                '<div class="diff-sentence">' + diffTokensHtml + '</div>' +
              '</div>';
          }

          const showAnswerDetails = !!AppState.settings.revealAfterWrong;
          return '<div class="feedback-panel">' +
            '<div class="feedback-header">' +
              '<span class="feedback-status bad">' + renderSvgIcon('alert-circle', { width: 17, height: 17 }) + 'Gần đúng rồi! · ' + (res ? res.accuracy : 0) + '% (' + (res ? res.correctCount : 0) + '/' + (res ? res.totalWords : 0) + ' từ)</span>' +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
                '<button class="btn btn-outline btn-sm" id="fb-speak-sentence">' + renderSvgIcon('volume-2', { width: 14, height: 14 }) + '<span>Nghe lại</span></button>' +
                '<button class="btn btn-outline btn-sm" id="fb-retry-btn">Thử lại</button>' +
                '<button class="btn btn-soft btn-sm" id="fb-reveal-btn">Xem đáp án</button>' +
              '</div>' +
            '</div>' +
            diffSectionHtml +
            (showAnswerDetails
              ? '<div><div class="diff-row-label">Đáp án</div><div class="answer-sentence">' + answerTokensHtml + '</div></div>' +
                (sentence.vietnamese ? '<div class="feedback-vi-text">' + escapeHtml(sentence.vietnamese) + '</div>' : '') +
                vocabStripHtml
              : '') +
          '</div>';
        },
        buildDockHTML(sentence) {
          if (!sentence) return '';
          const diff = DictationEngine.getDifficulty();
          const checkedInfo = AppState.session.checked[sentence.id] || {};
          const showTrans = !!AppState.settings.showTranslation && diff !== 'blind';
          const isBookmarked = !!AppState.bookmarks[sentence.id];
          const isNoteOpen = AppState.ui.noteOpenFor === sentence.id;
          const hasNote = !!(AppState.notes[sentence.id] || '').trim();
          const autoNextOn = !!AppState.settings.autoNext;

          const isLastSentence = AppState.session.sentenceIndex === AppState.session.sentences.length - 1;
          const primaryIsContinue = (checkedInfo.result && checkedInfo.result.isPerfect) || checkedInfo.revealed;
          const primaryLabel = primaryIsContinue ? (isLastSentence ? 'Hoàn thành' : 'Tiếp tục') : 'Kiểm tra';

          const kbdBadge = function (label) {
            return AppState.settings.showShortcuts ? '<span class="kbd-key">' + escapeHtml(label) + '</span>' : '';
          };

          return '<div class="stage-dock">' +
            '<div class="dock-helpers">' +
              (diff !== 'blind'
                ? '<button id="dock-toggle-trans" class="dock-helper-btn ' + (showTrans ? '' : 'neutral') + '" title="Hiện/Ẩn nghĩa tiếng Việt (Alt+M)">' +
                    renderSvgIcon(showTrans ? 'eye-off' : 'languages', { width: 14, height: 14 }) +
                    '<span>' + (showTrans ? 'Ẩn nghĩa' : 'Hiện nghĩa') + '</span>' +
                  '</button>' +
                  '<button id="dock-hint-btn" class="dock-helper-btn neutral" title="Gợi ý từng cấp độ cho từ hiện tại (Alt+H)">' +
                    renderSvgIcon('lightbulb', { width: 14, height: 14 }) +
                    '<span>Gợi ý từ</span>' +
                  '</button>'
                : '') +
              '<button id="dock-bookmark-btn" class="dock-helper-btn ' + (isBookmarked ? '' : 'neutral') + '" title="Lưu câu để ôn lại (Alt+B)">' +
                renderSvgIcon(isBookmarked ? 'bookmark-check' : 'bookmark', { width: 14, height: 14 }) +
                '<span>' + (isBookmarked ? 'Đã lưu câu' : 'Lưu câu') + '</span>' +
              '</button>' +
              '<button id="dock-note-btn" class="dock-helper-btn ' + (isNoteOpen || hasNote ? '' : 'neutral') + '" title="Ghi chú cá nhân cho câu này">' +
                renderSvgIcon('sticky-note', { width: 14, height: 14 }) +
                '<span>Ghi chú' + (hasNote ? ' •' : '') + '</span>' +
              '</button>' +
              '<button id="dock-autonext-btn" class="dock-helper-btn ' + (autoNextOn ? '' : 'neutral') + '" title="Tự động chuyển câu khi đúng 100% (Alt+N)">' +
                '<span>Auto Next: ' + (autoNextOn ? 'On' : 'Off') + '</span>' +
              '</button>' +
            '</div>' +
            '<div class="dock-actions">' +
              '<button id="dock-prev-btn" class="icon-btn" title="Câu trước (Shift+←)" ' + (AppState.session.sentenceIndex === 0 ? 'disabled style="opacity:0.4;cursor:not-allowed"' : '') + '>' +
                renderSvgIcon('arrow-left', { width: 18, height: 18 }) +
              '</button>' +
              '<button id="dock-play-btn" class="btn btn-outline">' +
                kbdBadge('Ctrl') +
                renderSvgIcon('volume-2', { width: 16, height: 16 }) +
                '<span>Phát âm</span>' +
              '</button>' +
              '<button id="dock-reveal-btn" class="btn btn-outline">' +
                kbdBadge('Alt') +
                '<span>' + (checkedInfo.revealed ? 'Ẩn đáp án' : 'Hiện đáp án') + '</span>' +
              '</button>' +
              '<button id="dock-retry-btn" class="btn btn-outline">' +
                kbdBadge('Esc') +
                '<span>Làm lại</span>' +
              '</button>' +
              '<button id="dock-primary-btn" class="btn ' + (primaryIsContinue ? 'btn-primary' : 'btn-outline-primary') + '" data-primary-mode="' + (primaryIsContinue ? 'next' : 'check') + '">' +
                kbdBadge('Enter') +
                '<span>' + primaryLabel + '</span>' +
              '</button>' +
              '<button id="dock-next-btn" class="icon-btn" title="Câu tiếp theo (Shift+→)">' +
                renderSvgIcon('arrow-right', { width: 18, height: 18 }) +
              '</button>' +
            '</div>' +
            '<div class="dock-caption">' +
              '<span>Nghe không giới hạn</span>' +
              '<span aria-hidden="true">·</span>' +
              '<button id="dock-speed-btn" style="text-decoration:underline;color:var(--muted);padding:0">Tốc độ ' + Number(AppState.settings.rate).toFixed(2) + 'x</button>' +
            '</div>' +
          '</div>';
        },
        buildNoteBoxHTML(sentence) {
          if (!sentence || AppState.ui.noteOpenFor !== sentence.id) return '';
          const noteVal = AppState.notes[sentence.id] || '';
          return '<div class="note-box">' +
            '<div style="display:flex;align-items:center;justify-content:space-between">' +
              '<span class="label-caps" style="color:var(--muted)">Ghi chú cá nhân</span>' +
              '<button id="note-close-btn" class="icon-btn" style="width:26px;height:26px" title="Đóng ghi chú">' + renderSvgIcon('x', { width: 14, height: 14 }) + '</button>' +
            '</div>' +
            '<textarea id="sentence-note-input" class="note-textarea" placeholder="Ghi lại cấu trúc ngữ pháp, nối âm hoặc mẹo nhớ câu này...">' + escapeHtml(noteVal) + '</textarea>' +
          '</div>';
        },
        updateAccuracyRingDOM(accVal) {
          const fg = document.getElementById('accuracy-ring-fg');
          const num = document.getElementById('accuracy-ring-num');
          if (!fg || !num) return;
          const circumference = 2 * Math.PI * 26;
          const hasVal = typeof accVal === 'number';
          const dashOffset = hasVal ? circumference * (1 - accVal / 100) : circumference;
          const ringColor = !hasVal ? 'var(--line)' : accVal >= 80 ? 'var(--p)' : accVal >= 50 ? 'var(--warning)' : 'var(--bad)';
          fg.setAttribute('stroke', ringColor);
          fg.setAttribute('stroke-dashoffset', dashOffset.toFixed(2));
          num.style.color = hasVal ? ringColor : 'var(--muted)';
          num.textContent = hasVal ? accVal + '%' : '—';
        },
        updateAudioStatusDOM() {
          const wf = document.getElementById('ws-waveform');
          if (wf) wf.classList.toggle('playing', !!AppState.audio.isPlaying);

          const dot = document.getElementById('audio-status-dot');
          const lbl = document.getElementById('audio-status-label');
          const status = AppState.audio.status || 'ready';
          if (dot) {
            dot.classList.remove('playing', 'paused');
            if (status === 'playing') dot.classList.add('playing');
            else if (status === 'paused') dot.classList.add('paused');
          }
          if (lbl) {
            lbl.textContent = status === 'playing' ? 'Playing' : status === 'paused' ? 'Paused' : 'Ready';
          }

          const voiceEl = document.getElementById('ws-voice-label');
          if (voiceEl) voiceEl.textContent = AudioEngine.sourceLabel || (DictationEngine.getCurrentSentence()?.audio ? 'Original audio' : AudioEngine.getVoiceShortLabel());

          const sentence = DictationEngine.getCurrentSentence();
          const replayEl = document.getElementById('ws-replay-count');
          if (replayEl && sentence) {
            const c = AppState.session.checked[sentence.id];
            replayEl.textContent = (c && c.replayCount ? c.replayCount : 0) + ' lượt';
          }

          const curRate = Number(AppState.settings.rate || 1.0);
          document.querySelectorAll('[data-quick-rate]').forEach(function (btn) {
            const r = Number(btn.getAttribute('data-quick-rate'));
            btn.classList.toggle('active', Math.abs(r - curRate) < 0.01);
          });
        },
        updateFeedbackDOM() {
          const holder = document.getElementById('stage-feedback-holder');
          const sentence = DictationEngine.getCurrentSentence();
          if (!holder || !sentence) return;
          holder.innerHTML = this.buildFeedbackHTML(sentence);
          refreshIcons();
        },
        updateDockDOM() {
          const holder = document.getElementById('stage-dock-holder');
          const sentence = DictationEngine.getCurrentSentence();
          if (!holder || !sentence) return;
          holder.innerHTML = this.buildDockHTML(sentence);
          refreshIcons();
        },
        updateNoteBoxDOM() {
          const holder = document.getElementById('stage-note-holder');
          const sentence = DictationEngine.getCurrentSentence();
          if (!holder || !sentence) return;
          holder.innerHTML = this.buildNoteBoxHTML(sentence);
          refreshIcons();
        },
        updateAllSlotsStateDOM() {
          const sentence = DictationEngine.getCurrentSentence();
          if (!sentence || DictationEngine.isFreeTypeMode(DictationEngine.getDifficulty())) return;
          const canvas = document.getElementById('word-canvas');
          if (!canvas) return;
          const editable = DictationEngine.getEditableSlots(sentence);
          const typedArr = DictationEngine.getTypedSlotsArray(sentence);
          const checkedInfo = AppState.session.checked[sentence.id] || {};
          const diff = DictationEngine.getDifficulty();
          const master = document.getElementById('smart-master-input');
          const caretPos = master && typeof master.selectionStart === 'number' ? master.selectionStart : null;

          for (let eIdx = 0; eIdx < editable.length; eIdx++) {
            const slotEl = canvas.querySelector('[data-edit-slot="' + eIdx + '"]');
            if (!slotEl) continue;
            const slot = editable[eIdx];
            const typedVal = typedArr[eIdx] || '';
            const targetWord = slot.clean || slot.raw;
            const isActive = eIdx === AppState.ui.activeSlotIndex;
            const revealLevel = HintEngine.getSlotRevealLevel(sentence.id, eIdx);

            slotEl.classList.toggle('active', isActive);
            slotEl.classList.toggle('has-text', !!typedVal);
            slotEl.classList.remove('is-correct', 'is-wrong');

            if (checkedInfo.result) {
              const normTyped = AnswerEngine.normalizeText(typedVal, AppState.settings.strictMode, AppState.settings.ignoreCase);
              const normTarget = AnswerEngine.normalizeText(targetWord, AppState.settings.strictMode, AppState.settings.ignoreCase);
              slotEl.classList.add(normTyped === normTarget ? 'is-correct' : 'is-wrong');
            } else if (AppState.settings.liveFeedback && typedVal) {
              const normTyped = AnswerEngine.normalizeText(typedVal, AppState.settings.strictMode, AppState.settings.ignoreCase);
              const normTarget = AnswerEngine.normalizeText(targetWord, AppState.settings.strictMode, AppState.settings.ignoreCase);
              if (normTarget.indexOf(normTyped) !== 0) {
                slotEl.classList.add('is-wrong');
              }
            }

            slotEl.style.minWidth = measureWordWidth(typedVal, targetWord) + 'px';
            const textEl = slotEl.querySelector('.word-slot-text');
            if (!textEl) continue;

            let hintPrefix = '';
            if (!typedVal) {
              if (diff === 'basic' && targetWord.length > 0) hintPrefix = targetWord.charAt(0);
              else if (revealLevel === 1 && targetWord.length > 0) hintPrefix = targetWord.charAt(0);
              else if (revealLevel >= 2 && targetWord.length > 1) hintPrefix = targetWord.slice(0, Math.min(targetWord.length, revealLevel));
            }

            if (typedVal) {
              if (isActive) {
                const pos = caretPos !== null ? Math.max(0, Math.min(typedVal.length, caretPos)) : typedVal.length;
                textEl.innerHTML = '<span>' + escapeHtml(typedVal.slice(0, pos)) + '</span><span class="caret-bar"></span><span>' + escapeHtml(typedVal.slice(pos)) + '</span>';
              } else {
                textEl.innerHTML = '<span>' + escapeHtml(typedVal) + '</span>';
              }
            } else {
              textEl.innerHTML = (hintPrefix ? '<span class="word-slot-hint">' + escapeHtml(hintPrefix) + '</span>' : '') + (isActive ? '<span class="caret-bar"></span>' : '');
            }
          }
        },
        updateWordSlotDOM(eIdx, caretPos) {
          const sentence = DictationEngine.getCurrentSentence();
          const canvas = document.getElementById('word-canvas');
          if (!sentence || !canvas) return;
          const editable = DictationEngine.getEditableSlots(sentence);
          const slot = editable[eIdx];
          if (!slot) return;
          const slotEl = canvas.querySelector('[data-edit-slot="' + eIdx + '"]');
          if (!slotEl) return;

          const typedArr = DictationEngine.getTypedSlotsArray(sentence);
          const typedVal = typedArr[eIdx] || '';
          const targetWord = slot.clean || slot.raw;
          const checkedInfo = AppState.session.checked[sentence.id] || {};
          const diff = DictationEngine.getDifficulty();
          const revealLevel = HintEngine.getSlotRevealLevel(sentence.id, eIdx);
          const isActive = eIdx === AppState.ui.activeSlotIndex;

          slotEl.style.minWidth = measureWordWidth(typedVal, targetWord) + 'px';
          slotEl.classList.toggle('has-text', !!typedVal);
          slotEl.classList.remove('is-correct', 'is-wrong');
          if (checkedInfo.result) {
            const normTyped = AnswerEngine.normalizeText(typedVal, AppState.settings.strictMode, AppState.settings.ignoreCase);
            const normTarget = AnswerEngine.normalizeText(targetWord, AppState.settings.strictMode, AppState.settings.ignoreCase);
            slotEl.classList.add(normTyped === normTarget ? 'is-correct' : 'is-wrong');
          } else if (AppState.settings.liveFeedback && typedVal) {
            const normTyped = AnswerEngine.normalizeText(typedVal, AppState.settings.strictMode, AppState.settings.ignoreCase);
            const normTarget = AnswerEngine.normalizeText(targetWord, AppState.settings.strictMode, AppState.settings.ignoreCase);
            if (normTarget.indexOf(normTyped) !== 0) slotEl.classList.add('is-wrong');
          }

          const textEl = slotEl.querySelector('.word-slot-text');
          if (!textEl) return;

          let hintPrefix = '';
          if (!typedVal) {
            if (diff === 'basic' && targetWord.length > 0) hintPrefix = targetWord.charAt(0);
            else if (revealLevel === 1 && targetWord.length > 0) hintPrefix = targetWord.charAt(0);
            else if (revealLevel >= 2 && targetWord.length > 1) hintPrefix = targetWord.slice(0, Math.min(targetWord.length, revealLevel));
          }

          if (typedVal) {
            if (isActive) {
              const pos = typeof caretPos === 'number' ? Math.max(0, Math.min(typedVal.length, caretPos)) : typedVal.length;
              textEl.innerHTML = '<span>' + escapeHtml(typedVal.slice(0, pos)) + '</span><span class="caret-bar"></span><span>' + escapeHtml(typedVal.slice(pos)) + '</span>';
            } else {
              textEl.innerHTML = '<span>' + escapeHtml(typedVal) + '</span>';
            }
          } else {
            textEl.innerHTML = (hintPrefix ? '<span class="word-slot-hint">' + escapeHtml(hintPrefix) + '</span>' : '') + (isActive ? '<span class="caret-bar"></span>' : '');
          }
        },
        renderDictationStageHTML() {
          const sentence = DictationEngine.getCurrentSentence();
          if (!sentence) return '';

          const diff = DictationEngine.getDifficulty();
          const checkedInfo = AppState.session.checked[sentence.id] || {};
          const accVal = typeof checkedInfo.accuracy === 'number' ? checkedInfo.accuracy : null;
          const circumference = 2 * Math.PI * 26;
          const dashOffset = accVal !== null ? circumference * (1 - accVal / 100) : circumference;
          const ringColor = accVal === null ? 'var(--line)' : accVal >= 80 ? 'var(--p)' : accVal >= 50 ? 'var(--warning)' : 'var(--bad)';
          const showTrans = !!AppState.settings.showTranslation && diff !== 'blind';

          const imgSrc = diff !== 'blind' ? normalizeImageUrl(sentence.groupImage || sentence.image) : '';
          let imageHtml = '';
          if (imgSrc) {
            imageHtml =
              '<div class="sentence-image-box" id="sentence-image-box" data-lightbox-src="' + escapeHtml(imgSrc) + '" title="Nhấp để phóng to hình minh họa">' +
                '<img src="' + escapeHtml(imgSrc) + '" alt="Hình minh họa câu luyện nghe" loading="lazy" referrerpolicy="no-referrer" />' +
              '</div>';
          }

          let typingAreaHtml = '';
          if (DictationEngine.isFreeTypeMode(diff)) {
            const rawVal = AppState.session.answers[sentence.id] || '';
            const ph = diff === 'blind'
              ? 'Chế độ Nghe mù · Không có gợi ý hay hình minh họa, nhập toàn bộ câu bạn nghe được...'
              : 'Nghe và nhập toàn bộ câu tiếng Anh bạn nghe được...';
            typingAreaHtml =
              '<div class="expert-input-wrap">' +
                '<textarea id="expert-dictation-input" class="expert-textarea" placeholder="' + ph + '" rows="2" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">' + escapeHtml(rawVal) + '</textarea>' +
              '</div>';
          } else {
            const slots = DictationEngine.getWordSlots(sentence);
            const typedArr = DictationEngine.getTypedSlotsArray(sentence);
            let editCounter = 0;
            const slotNodes = slots.map(function (slot) {
              if (!slot.editable) {
                return '<div class="word-slot static-word">' + escapeHtml(slot.raw) + '</div>';
              }
              const eIdx = editCounter++;
              const typedVal = typedArr[eIdx] || '';
              const revealLevel = HintEngine.getSlotRevealLevel(sentence.id, eIdx);
              const isActive = eIdx === AppState.ui.activeSlotIndex;
              const targetWord = slot.clean || slot.raw;

              let hintPrefix = '';
              if (!typedVal) {
                if (diff === 'basic' && targetWord.length > 0) hintPrefix = targetWord.charAt(0);
                else if (revealLevel === 1 && targetWord.length > 0) hintPrefix = targetWord.charAt(0);
                else if (revealLevel >= 2 && targetWord.length > 1) hintPrefix = targetWord.slice(0, Math.min(targetWord.length, revealLevel));
              }

              const minW = measureWordWidth(typedVal, targetWord);
              let stateClass = '';
              if (checkedInfo.result) {
                const normTyped = AnswerEngine.normalizeText(typedVal, AppState.settings.strictMode, AppState.settings.ignoreCase);
                const normTarget = AnswerEngine.normalizeText(targetWord, AppState.settings.strictMode, AppState.settings.ignoreCase);
                stateClass = normTyped === normTarget ? 'is-correct' : 'is-wrong';
              } else if (AppState.settings.liveFeedback && typedVal) {
                const normTyped = AnswerEngine.normalizeText(typedVal, AppState.settings.strictMode, AppState.settings.ignoreCase);
                const normTarget = AnswerEngine.normalizeText(targetWord, AppState.settings.strictMode, AppState.settings.ignoreCase);
                if (normTarget.indexOf(normTyped) !== 0) stateClass = 'is-wrong';
              }

              const displayHtml = typedVal
                ? '<span>' + escapeHtml(typedVal) + '</span>' + (isActive ? '<span class="caret-bar"></span>' : '')
                : (hintPrefix ? '<span class="word-slot-hint">' + escapeHtml(hintPrefix) + '</span>' : '') + (isActive ? '<span class="caret-bar"></span>' : '');

              return '<div class="word-slot ' + (isActive ? 'active ' : '') + (typedVal ? 'has-text ' : '') + stateClass + '" data-edit-slot="' + eIdx + '" style="min-width:' + minW + 'px">' +
                '<div class="word-slot-text">' + displayHtml + '</div>' +
                '<div class="word-slot-line"></div>' +
              '</div>';
            }).join('');

            typingAreaHtml =
              '<div id="typing-stage-wrap" style="width:100%;display:flex;justify-content:center;position:relative">' +
                '<div class="word-canvas" id="word-canvas">' + slotNodes + '</div>' +
                '<input id="smart-master-input" class="smart-hidden-input" type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Ô nhập câu nghe chép chính tả" />' +
              '</div>';
          }

          const modeHints = {
            basic: 'Điền từ (Cơ bản) · Hiện chữ cái đầu tiên của mỗi từ',
            intermediate: 'Điền từ (Trung bình) · Điền các từ bị khuyết trong câu',
            vocab: (sentence.vocab && sentence.vocab.length > 0)
              ? 'Điền từ (Từ vựng trọng tâm) · Điền các cụm từ trọng tâm'
              : 'Từ vựng trọng tâm (câu này chưa gắn từ vựng, chuyển sang toàn câu)',
            mistake: 'Điền từ (Từ hay sai) · Chỉ ẩn các từ bạn từng viết sai',
            advanced: 'Nghe chép (Nâng cao) · Ẩn toàn bộ từ, giữ độ dài gợi ý',
            expert: 'Nghe chép (Chuyên sâu) · Tự do nghe và chép toàn bộ câu',
            blind: 'Nghe chép (Nghe mù) · Tắt ảnh, nghĩa và gợi ý để thử thách tối đa'
          };

          const translationHtml = showTrans && sentence.vietnamese
            ? '<div class="translation-box">' + escapeHtml(sentence.vietnamese) + '</div>'
            : '';

          const noVoiceBanner = !sentence.audio && AudioEngine.supported && AppState.audio.voices.length === 0
            ? '<div style="font-size:12px;color:var(--warning);background:var(--warning-bg);padding:6px 12px;border-radius:8px;margin-bottom:4px">Trình duyệt chưa tìm thấy giọng đọc tiếng Anh hệ thống. Bạn vẫn có thể luyện chép chính tả hoặc kiểm tra Cài đặt âm thanh.</div>'
            : '';

          const curRate = Number(AppState.settings.rate || 1.0);
          const speedBtns = [0.5, 0.75, 1.0, 1.25, 1.5].map(function (r) {
            return '<button class="speed-pill ' + (Math.abs(r - curRate) < 0.01 ? 'active' : '') + '" data-quick-rate="' + r + '" title="Tốc độ ' + r + 'x">' + r + 'x</button>';
          }).join('');

          const audioStatus = AppState.audio.status || 'ready';
          const replayCnt = checkedInfo.replayCount || 0;

          return '' +
            '<div class="stage-header">' +
              '<div class="stage-mode-group">' +
                '<button id="stage-listen-pill" class="btn btn-soft btn-sm">' +
                  renderSvgIcon('headphones', { width: 15, height: 15 }) +
                  '<span>Luyện nghe</span>' +
                '</button>' +
                '<select id="difficulty-select" class="mode-select" aria-label="Chọn chế độ luyện tập">' +
                  '<optgroup label="Điền từ">' +
                    '<option value="basic" ' + (diff === 'basic' ? 'selected' : '') + '>Cơ bản (gợi ý chữ đầu)</option>' +
                    '<option value="intermediate" ' + (diff === 'intermediate' ? 'selected' : '') + '>Trung bình (khuyết từ)</option>' +
                    '<option value="vocab" ' + (diff === 'vocab' ? 'selected' : '') + '>Từ vựng trọng tâm</option>' +
                    '<option value="mistake" ' + (diff === 'mistake' ? 'selected' : '') + '>Từ hay sai</option>' +
                  '</optgroup>' +
                  '<optgroup label="Nghe chép">' +
                    '<option value="advanced" ' + (diff === 'advanced' ? 'selected' : '') + '>Nâng cao (ẩn cả câu)</option>' +
                    '<option value="expert" ' + (diff === 'expert' ? 'selected' : '') + '>Chuyên sâu (tự do)</option>' +
                    '<option value="blind" ' + (diff === 'blind' ? 'selected' : '') + '>Nghe mù (không gợi ý)</option>' +
                  '</optgroup>' +
                '</select>' +
              '</div>' +
              '<div class="stage-audio-player" id="ws-audio-player">' +
                '<span class="audio-meta-chip" title="Trạng thái phát âm">' +
                  '<span id="audio-status-dot" class="audio-status-dot ' + (audioStatus === 'playing' ? 'playing' : audioStatus === 'paused' ? 'paused' : '') + '"></span>' +
                  '<span id="audio-status-label">' + (audioStatus === 'playing' ? 'Playing' : audioStatus === 'paused' ? 'Paused' : 'Ready') + '</span>' +
                '</span>' +
                '<button id="ws-waveform" class="waveform-bars' + (AppState.audio.isPlaying ? ' playing' : '') + '" title="Nhấp để nghe lại câu" aria-label="Phát âm thanh">' +
                  '<span class="waveform-bar"></span><span class="waveform-bar"></span><span class="waveform-bar"></span><span class="waveform-bar"></span><span class="waveform-bar"></span><span class="waveform-bar"></span><span class="waveform-bar"></span>' +
                '</button>' +
                '<div class="speed-pills">' + speedBtns + '</div>' +
                '<button id="stage-slow-btn" class="btn btn-outline btn-sm" style="min-height:30px;padding:4px 9px;font-size:12px" title="Nghe chậm 0.75x (Alt+S)">0.75x Chậm</button>' +
                '<button id="stage-stop-audio-btn" class="icon-btn" style="width:30px;height:30px" title="Dừng phát âm" aria-label="Dừng phát âm">' + renderSvgIcon('square', { width: 13, height: 13 }) + '</button>' +
                '<span class="audio-meta-chip tabular-nums" title="Giọng đọc & số lần nghe">' +
                  '<span id="ws-voice-label">' + escapeHtml(AudioEngine.sourceLabel || (sentence.audio ? 'Original audio' : AudioEngine.getVoiceShortLabel())) + '</span>' +
                  '<span aria-hidden="true">·</span>' +
                  '<span id="ws-replay-count">' + replayCnt + ' lượt</span>' +
                '</span>' +
              '</div>' +
              '<div class="accuracy-ring-wrap" id="accuracy-ring-wrap" title="Độ chính xác câu hiện tại">' +
                '<svg class="accuracy-ring-svg" viewBox="0 0 64 64">' +
                  '<circle class="accuracy-ring-bg" cx="32" cy="32" r="26"></circle>' +
                  '<circle id="accuracy-ring-fg" class="accuracy-ring-fg" cx="32" cy="32" r="26" stroke="' + ringColor + '" stroke-dasharray="' + circumference.toFixed(2) + '" stroke-dashoffset="' + dashOffset.toFixed(2) + '"></circle>' +
                '</svg>' +
                '<div class="accuracy-ring-label">' +
                  '<span id="accuracy-ring-num" class="accuracy-ring-num" style="color:' + (accVal === null ? 'var(--muted)' : ringColor) + '">' + (accVal !== null ? accVal + '%' : '—') + '</span>' +
                  '<span class="accuracy-ring-caption">CHÍNH XÁC</span>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="stage-center" id="stage-center">' +
              noVoiceBanner +
              imageHtml +
              typingAreaHtml +
              '<div id="stage-trans-holder">' + translationHtml + '</div>' +
              '<div id="stage-note-holder" style="width:100%;display:flex;justify-content:center">' + this.buildNoteBoxHTML(sentence) + '</div>' +
              '<div id="stage-feedback-holder" style="width:100%;display:flex;justify-content:center">' + this.buildFeedbackHTML(sentence) + '</div>' +
              '<div style="font-size:12.5px;color:var(--muted);text-align:center">' + (modeHints[diff] || '') + '</div>' +
            '</div>' +
            '<div id="stage-dock-holder">' + this.buildDockHTML(sentence) + '</div>';
        },
        renderDictation() {
          return '<div id="ws-topbar-holder">' + this.renderWorkspaceTopbarHTML() + '</div>' +
            '<section class="dictation-stage" id="dictation-stage">' + this.renderDictationStageHTML() + '</section>';
        },
        renderDictationStageOnly() {
          const stage = document.getElementById('dictation-stage');
          if (!stage) return;
          stage.innerHTML = this.renderDictationStageHTML();
          this.renderWorkspaceTopbarOnly();
          this.bindDictationInputEvents();
          refreshIcons();
        },
        focusDictationInput() {
          const expert = document.getElementById('expert-dictation-input');
          if (expert) {
            expert.focus();
            return;
          }
          const hidden = document.getElementById('smart-master-input');
          if (hidden) {
            hidden.focus();
          }
        },
        bindDictationInputEvents() {
          const sentence = DictationEngine.getCurrentSentence();
          if (!sentence) return;

          const imgBox = document.getElementById('sentence-image-box');
          if (imgBox) {
            const imgEl = imgBox.querySelector('img');
            if (imgEl) {
              imgEl.addEventListener('error', function () {
                imgBox.style.display = 'none';
              });
            }
          }

          const expert = document.getElementById('expert-dictation-input');
          if (expert) {
            AppState.ui.activeInputEl = expert;
            expert.addEventListener('input', function () {
              const diff = DictationEngine.getDifficulty();
              AppState.session.answers[sentence.id] = expert.value;
              if (!AppState.session.rawAnswersByMode[sentence.id]) AppState.session.rawAnswersByMode[sentence.id] = {};
              AppState.session.rawAnswersByMode[sentence.id][diff] = expert.value;
              StorageService.scheduleSaveActiveSession();
            });
            expert.addEventListener('paste', function (e) {
              if (!AppState.settings.allowPaste) {
                e.preventDefault();
                showToast('Đã khóa dán văn bản', 'Bạn có thể bật lại trong Cài đặt.', 'warning');
              }
            });
            setTimeout(function () { expert.focus(); }, 30);
            return;
          }

          const master = document.getElementById('smart-master-input');
          const canvas = document.getElementById('word-canvas');
          const center = document.getElementById('stage-center');
          if (!master || !canvas) return;
          AppState.ui.activeInputEl = master;

          const editable = DictationEngine.getEditableSlots(sentence);
          function syncMasterValue(moveCaretToEnd) {
            const arr = DictationEngine.getTypedSlotsArray(sentence);
            const idx = Math.min(AppState.ui.activeSlotIndex, Math.max(0, editable.length - 1));
            AppState.ui.activeSlotIndex = idx;
            master.value = arr[idx] || '';
            if (moveCaretToEnd) {
              const len = master.value.length;
              try { master.setSelectionRange(len, len); } catch (err) {}
            }
          }
          syncMasterValue(true);

          function switchSlot(nextIdx, caretAtStart) {
            if (editable.length === 0) return;
            const bounded = Math.max(0, Math.min(editable.length - 1, nextIdx));
            AppState.ui.activeSlotIndex = bounded;
            const arr = DictationEngine.getTypedSlotsArray(sentence);
            master.value = arr[bounded] || '';
            const pos = caretAtStart ? 0 : master.value.length;
            try { master.setSelectionRange(pos, pos); } catch (err) {}
            UIEngine.updateAllSlotsStateDOM();
            master.focus();
          }

          canvas.querySelectorAll('[data-edit-slot]').forEach(function (el) {
            el.addEventListener('click', function (e) {
              e.stopPropagation();
              const idx = Number(el.getAttribute('data-edit-slot'));
              switchSlot(idx, false);
            });
          });

          if (center) {
            center.addEventListener('click', function (e) {
              if (e.target.closest('button') || e.target.closest('.sentence-image-box') || e.target.closest('.feedback-panel') || e.target.closest('.note-box')) return;
              master.focus();
            });
          }

          master.addEventListener('compositionstart', function () {
            AppState.ui.isComposing = true;
          });
          master.addEventListener('compositionend', function () {
            AppState.ui.isComposing = false;
            const val = master.value;
            const arr = DictationEngine.getTypedSlotsArray(sentence);
            const idx = AppState.ui.activeSlotIndex;
            arr[idx] = val.replace(/\s+/g, '');
            master.value = arr[idx];
            DictationEngine.setTypedSlotsArray(sentence, arr);
            UIEngine.updateWordSlotDOM(idx, master.selectionStart);
          });

          master.addEventListener('paste', function (e) {
            if (!AppState.settings.allowPaste) {
              e.preventDefault();
              showToast('Đã khóa dán văn bản', 'Bạn có thể bật lại trong Cài đặt.', 'warning');
              return;
            }
            const text = (e.clipboardData || window.clipboardData).getData('text');
            if (!text) return;
            e.preventDefault();
            const pastedWords = text.trim().split(/\s+/).filter(Boolean);
            if (pastedWords.length === 0) return;
            const arr = DictationEngine.getTypedSlotsArray(sentence);
            let idx = AppState.ui.activeSlotIndex;
            pastedWords.forEach(function (w) {
              if (idx < editable.length) {
                arr[idx] = w;
                idx++;
              }
            });
            DictationEngine.setTypedSlotsArray(sentence, arr);
            switchSlot(Math.min(idx, Math.max(0, editable.length - 1)), false);
          });

          master.addEventListener('input', function () {
            if (AppState.ui.isComposing) {
              const arrC = DictationEngine.getTypedSlotsArray(sentence);
              arrC[AppState.ui.activeSlotIndex] = master.value;
              DictationEngine.setTypedSlotsArray(sentence, arrC, true);
              UIEngine.updateWordSlotDOM(AppState.ui.activeSlotIndex, master.selectionStart);
              return;
            }
            const val = master.value;
            const arr = DictationEngine.getTypedSlotsArray(sentence);
            const idx = AppState.ui.activeSlotIndex;

            if (val.indexOf(' ') !== -1) {
              const tokens = val.trim().split(/\s+/).filter(Boolean);
              if (tokens.length <= 1) {
                arr[idx] = val.replace(/\s+/g, '');
                DictationEngine.setTypedSlotsArray(sentence, arr);
                if (idx < editable.length - 1) {
                  switchSlot(idx + 1, true);
                } else {
                  master.value = arr[idx];
                  UIEngine.updateWordSlotDOM(idx, master.selectionStart);
                }
              } else {
                let cursor = idx;
                tokens.forEach(function (tok) {
                  if (cursor < editable.length) {
                    arr[cursor] = tok;
                    cursor++;
                  }
                });
                DictationEngine.setTypedSlotsArray(sentence, arr);
                switchSlot(Math.min(cursor, Math.max(0, editable.length - 1)), false);
              }
              return;
            }

            arr[idx] = val;
            DictationEngine.setTypedSlotsArray(sentence, arr);
            UIEngine.updateWordSlotDOM(idx, master.selectionStart);
          });

          master.addEventListener('keyup', function (e) {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
              UIEngine.updateWordSlotDOM(AppState.ui.activeSlotIndex, master.selectionStart);
            }
          });

          master.addEventListener('keydown', function (e) {
            const idx = AppState.ui.activeSlotIndex;
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
              e.stopPropagation();
              return;
            }
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
              e.preventDefault();
              if (DictationEngine.undo(sentence)) {
                syncMasterValue(true);
                UIEngine.updateAllSlotsStateDOM();
              }
              return;
            }
            if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
              e.preventDefault();
              if (DictationEngine.redo(sentence)) {
                syncMasterValue(true);
                UIEngine.updateAllSlotsStateDOM();
              }
              return;
            }

            if (e.key === 'Backspace' && master.value === '' && idx > 0) {
              e.preventDefault();
              switchSlot(idx - 1, false);
            } else if (e.key === 'ArrowLeft' && master.selectionStart === 0 && idx > 0) {
              e.preventDefault();
              switchSlot(idx - 1, false);
            } else if (e.key === 'ArrowRight' && master.selectionStart === master.value.length && idx < editable.length - 1) {
              e.preventDefault();
              switchSlot(idx + 1, true);
            }
          });

          setTimeout(function () { master.focus(); }, 25);
        },
        renderResults() {
          const s = AppState.session;
          const total = s.sentences.length;
          let firstCorrect = 0;
          let fixedCorrect = 0;
          let revealedCount = 0;
          let totalAcc = 0;
          let accCount = 0;
          let totalReplays = 0;
          const mistakeFreq = {};
          const wrongSentences = [];

          s.sentences.forEach(function (sent) {
            const c = s.checked[sent.id];
            if (c) {
              totalReplays += (c.replayCount || 0);
              if (typeof c.accuracy === 'number') {
                totalAcc += c.accuracy;
                accCount++;
              }
              if (c.revealed) {
                revealedCount++;
                wrongSentences.push(sent);
              } else if (c.firstAccuracy === 100 && c.hintsUsed === 0) {
                firstCorrect++;
              } else if (c.result && c.result.isPerfect) {
                fixedCorrect++;
                wrongSentences.push(sent);
              } else {
                wrongSentences.push(sent);
              }
              if (c.result && c.result.wrongWords) {
                c.result.wrongWords.forEach(function (w) {
                  if (!w) return;
                  const k = w.toLowerCase();
                  mistakeFreq[k] = (mistakeFreq[k] || 0) + 1;
                });
              }
            } else {
              wrongSentences.push(sent);
            }
          });

          const avgAcc = accCount > 0 ? Math.round(totalAcc / accCount) : 0;
          const needReviewCount = total - firstCorrect;
          const pctFirst = total > 0 ? Math.round((firstCorrect / total) * 100) : 0;
          const pctFixed = total > 0 ? Math.round((fixedCorrect / total) * 100) : 0;

          let nextLessonBtn = '';
          if (s.courseId && s.lessonId) {
            const c = AppState.data.courses.find(function (x) { return x.id === s.courseId; });
            if (c) {
              const idx = c.lessons.findIndex(function (l) { return l.id === s.lessonId; });
              if (idx !== -1 && idx < c.lessons.length - 1) {
                const nextL = c.lessons[idx + 1];
                nextLessonBtn = '<button class="btn btn-primary" data-start-lesson="' + escapeHtml(c.id) + '|' + escapeHtml(nextL.id) + '|1">Bài tiếp theo</button>';
              }
            }
          }

          const topWrong = Object.entries(mistakeFreq).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
          const wrongWordsHtml = topWrong.length > 0
            ? '<div style="display:flex;flex-wrap:wrap;gap:8px">' + topWrong.map(function (p) {
                return '<button class="vocab-action-btn" data-speak-word="' + escapeHtml(p[0]) + '">' +
                  renderSvgIcon('volume-2', { width: 14, height: 14 }) +
                  '<span>' + escapeHtml(p[0]) + ' (' + p[1] + ')</span>' +
                '</button>';
              }).join('') + '</div>'
            : '<p style="font-size:14px;color:var(--muted)">Không có từ sai đáng kể trong phiên học này.</p>';

          return '' +
            '<div style="max-width:880px;margin:0 auto">' +
              '<div class="card" style="margin-bottom:20px">' +
                '<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:20px">' +
                  '<div>' +
                    '<div style="font-size:13px;font-weight:600;color:var(--p)">Hoàn thành phiên luyện tập</div>' +
                    '<h1 style="font-size:28px;margin-top:4px">' + escapeHtml(s.title) + '</h1>' +
                    '<div class="meta-line" style="margin-top:4px">' + escapeHtml(s.subtitle || 'HENGLISH DICTATION') + '</div>' +
                  '</div>' +
                  '<div style="text-align:right">' +
                    '<div class="kpi-value tabular-nums" style="color:var(--p)">' + avgAcc + '%</div>' +
                    '<div style="font-size:12px;color:var(--muted)">Độ chính xác trung bình</div>' +
                  '</div>' +
                '</div>' +
                '<div class="kpi-grid-2x2" style="grid-template-columns:repeat(4,1fr);margin-bottom:24px">' +
                  '<div class="kpi-card"><div class="kpi-label">Đúng lần đầu</div><div class="kpi-value tabular-nums">' + firstCorrect + '/' + total + '</div></div>' +
                  '<div class="kpi-card"><div class="kpi-label">Cần ôn tập</div><div class="kpi-value tabular-nums">' + needReviewCount + '</div></div>' +
                  '<div class="kpi-card"><div class="kpi-label">Thời gian</div><div class="kpi-value tabular-nums">' + formatDuration(s.elapsedTime) + '</div></div>' +
                  '<div class="kpi-card"><div class="kpi-label">Số lượt nghe</div><div class="kpi-value tabular-nums">' + totalReplays + '</div></div>' +
                '</div>' +
                '<div style="display:flex;flex-direction:column;gap:12px;margin-bottom:24px">' +
                  '<div><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:5px"><span>Đúng ngay lần đầu</span><strong class="tabular-nums">' + firstCorrect + ' câu</strong></div><div class="bar"><i style="width:' + pctFirst + '%"></i></div></div>' +
                  '<div><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:5px"><span>Đúng sau khi sửa</span><strong class="tabular-nums">' + fixedCorrect + ' câu</strong></div><div class="bar"><i style="width:' + pctFixed + '%;background:var(--gold)"></i></div></div>' +
                  '<div><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:5px"><span>Xem đáp án / chưa hoàn thành</span><strong class="tabular-nums">' + (total - firstCorrect - fixedCorrect) + ' câu</strong></div><div class="bar"><i style="width:' + Math.max(0, 100 - pctFirst - pctFixed) + '%;background:var(--bad)"></i></div></div>' +
                '</div>' +
                '<div style="padding-top:16px;border-top:1px solid var(--line);margin-bottom:22px">' +
                  '<h3 style="font-size:15px;margin-bottom:10px">Từ hay viết sai trong bài</h3>' +
                  wrongWordsHtml +
                '</div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
                  (wrongSentences.length > 0 ? '<button id="res-review-wrong-btn" class="btn btn-outline-primary">Ôn tập ' + wrongSentences.length + ' câu chưa đúng lần đầu</button>' : '') +
                  '<button id="res-retry-lesson-btn" class="btn btn-outline">Làm lại bài học</button>' +
                  nextLessonBtn +
                  '<button class="btn btn-outline" data-route="' + (s.courseId ? 'course-detail' : 'home') + '">Quay lại</button>' +
                '</div>' +
              '</div>' +
            '</div>';
        }
      };

      /* =========================================
         14B. SECONDARY VIEWS & MODALS (REVIEW, VOCAB, FLASHCARDS, STATS, SETTINGS)
      ========================================= */
      UIEngine.renderReview = function () {
        const mistakeIds = ReviewEngine.getMistakeSentenceIds();
        const bookmarkIds = ReviewEngine.getBookmarkSentenceIds();
        const dueIds = ReviewEngine.getDueSentenceIds();
        const activeTab = AppState.reviewTab || 'due';

        let listIds = [];
        let emptyMsg = 'Chưa có câu nào trong mục này.';
        if (activeTab === 'mistakes') {
          listIds = mistakeIds;
          emptyMsg = 'Bạn chưa có câu nào từng trả lời sai.';
        } else if (activeTab === 'bookmarks') {
          listIds = bookmarkIds;
          emptyMsg = 'Bạn chưa đánh dấu câu nào. Hãy bấm "Lưu câu" trong lúc luyện nghe.';
        } else {
          listIds = dueIds;
          emptyMsg = 'Tuyệt vời! Hiện tại không có câu nào đến hạn ôn tập.';
        }

        const listHtml = listIds.map(function (id) {
          const meta = findSentenceMeta(id);
          if (!meta) return '';
          const s = meta.sentence;
          const imgSrc = normalizeImageUrl(s.image);
          const rev = AppState.review[id];
          const nextLabel = rev && rev.nextReviewAt ? new Date(rev.nextReviewAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
          return '<div class="lesson-row">' +
            (imgSrc
              ? '<div data-lightbox-src="' + escapeHtml(imgSrc) + '" title="Phóng to ảnh minh họa" style="width:56px;height:44px;border-radius:10px;overflow:hidden;border:1px solid var(--line);flex-shrink:0;cursor:zoom-in;background:var(--surface-subtle)">' +
                  '<img src="' + escapeHtml(imgSrc) + '" alt="Minh họa" loading="lazy" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;display:block" />' +
                '</div>'
              : '') +
            '<div style="flex:1;min-width:0">' +
              '<div style="font-weight:600;font-size:15px">' + escapeHtml(s.english) + '</div>' +
              (s.vietnamese ? '<div style="font-size:13px;color:var(--muted);margin-top:3px">' + escapeHtml(s.vietnamese) + '</div>' : '') +
              '<div class="meta-line" style="margin-top:6px">' +
                '<span>' + escapeHtml(meta.course.name) + '</span>' +
                '<span aria-hidden="true">·</span>' +
                '<span>' + escapeHtml(meta.lesson.name) + '</span>' +
                (nextLabel ? '<span aria-hidden="true">·</span><span>Ôn lại: ' + escapeHtml(nextLabel) + '</span>' : '') +
              '</div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0">' +
              '<button class="icon-btn" data-play-sentence-id="' + escapeHtml(s.id) + '" title="Nghe câu này">' + renderSvgIcon('volume-2', { width: 17, height: 17 }) + '</button>' +
              (activeTab === 'bookmarks'
                ? '<button class="icon-btn" data-toggle-bookmark="' + escapeHtml(s.id) + '" title="Bỏ lưu">' + renderSvgIcon('bookmark-x', { width: 17, height: 17 }) + '</button>'
                : activeTab === 'mistakes'
                ? '<button class="icon-btn" data-remove-mistake="' + escapeHtml(s.id) + '" title="Gỡ khỏi danh sách sai">' + renderSvgIcon('trash-2', { width: 17, height: 17 }) + '</button>'
                : '') +
            '</div>' +
          '</div>';
        }).join('');

        return '' +
          '<div class="section-header">' +
            '<div>' +
              '<h1 style="font-size:26px;font-weight:700">Trung tâm ôn tập</h1>' +
              '<p class="section-subtitle">Ôn tập ngắt quãng (Spaced Repetition) giúp ghi nhớ sâu hơn</p>' +
            '</div>' +
          '</div>' +
          '<div class="course-grid" style="margin-bottom:28px">' +
            '<div class="card" style="display:flex;flex-direction:column;gap:12px">' +
              '<div style="font-size:13px;color:var(--muted);font-weight:600">Câu từng sai</div>' +
              '<div class="kpi-value tabular-nums">' + mistakeIds.length + ' câu</div>' +
              '<p style="font-size:13px;color:var(--muted);flex:1">Ôn tập lại các câu từng trả lời sai hoặc xem đáp án.</p>' +
              '<button class="btn btn-outline-primary btn-sm" data-start-review="mistakes">Bắt đầu</button>' +
            '</div>' +
            '<div class="card" style="display:flex;flex-direction:column;gap:12px">' +
              '<div style="font-size:13px;color:var(--muted);font-weight:600">Câu đã lưu</div>' +
              '<div class="kpi-value tabular-nums">' + bookmarkIds.length + ' câu</div>' +
              '<p style="font-size:13px;color:var(--muted);flex:1">Luyện lại các câu hay bạn đã đánh dấu lưu.</p>' +
              '<button class="btn btn-outline-primary btn-sm" data-start-review="bookmarks">Bắt đầu</button>' +
            '</div>' +
            '<div class="card" style="display:flex;flex-direction:column;gap:12px">' +
              '<div style="font-size:13px;color:var(--muted);font-weight:600">Đến hạn ôn tập</div>' +
              '<div class="kpi-value tabular-nums">' + dueIds.length + ' câu</div>' +
              '<p style="font-size:13px;color:var(--muted);flex:1">Các câu đến hạn nhắc lại theo lịch 10 phút → 30 ngày.</p>' +
              '<button class="btn btn-primary btn-sm" data-start-review="due">Bắt đầu</button>' +
            '</div>' +
            '<div class="card" style="display:flex;flex-direction:column;gap:12px">' +
              '<div style="font-size:13px;color:var(--muted);font-weight:600">Luyện tập ngẫu nhiên</div>' +
              '<div class="kpi-value tabular-nums">15 câu</div>' +
              '<p style="font-size:13px;color:var(--muted);flex:1">Luyện tập ngẫu nhiên tối đa 15 câu từ các bài đã học.</p>' +
              '<button class="btn btn-outline-primary btn-sm" data-start-review="random">Bắt đầu</button>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px">' +
            '<div class="segmented">' +
              '<button class="segmented-btn ' + (activeTab === 'due' ? 'active' : '') + '" data-review-tab="due">Đến hạn (' + dueIds.length + ')</button>' +
              '<button class="segmented-btn ' + (activeTab === 'mistakes' ? 'active' : '') + '" data-review-tab="mistakes">Câu sai (' + mistakeIds.length + ')</button>' +
              '<button class="segmented-btn ' + (activeTab === 'bookmarks' ? 'active' : '') + '" data-review-tab="bookmarks">Đã lưu (' + bookmarkIds.length + ')</button>' +
            '</div>' +
          '</div>' +
          (listIds.length > 0
            ? '<div class="lesson-list">' + listHtml + '</div>'
            : this.renderEmptyOrErrorState('Danh sách trống', emptyMsg, '', ''));
      };

      UIEngine.renderVocabulary = function () {
        const activeTab = AppState.vocabTab || 'my';
        const myItems = VocabularyEngine.getAllItems();
        const sheetItems = VocabularyEngine.getAllSheetVocab();
        const sourceList = activeTab === 'all' ? sheetItems : myItems;
        const q = (AppState.vocabSearch || '').trim().toLowerCase();
        const statusFilter = AppState.vocabFilter || 'all';
        const courseFilter = AppState.vocabCourseFilter || 'all';

        const filtered = sourceList.filter(function (item) {
          if (activeTab === 'my') {
            if (statusFilter === 'unmastered' && item.mastered) return false;
            if (statusFilter === 'mastered' && !item.mastered) return false;
          }
          if (courseFilter !== 'all' && item.courseId !== courseFilter) return false;
          if (q) {
            return item.phrase.toLowerCase().indexOf(q) !== -1 ||
              item.english.toLowerCase().indexOf(q) !== -1 ||
              (item.vietnamese || '').toLowerCase().indexOf(q) !== -1;
          }
          return true;
        });

        const courseOpts = AppState.data.courses.map(function (c) {
          return '<option value="' + escapeHtml(c.id) + '" ' + (courseFilter === c.id ? 'selected' : '') + '>' + escapeHtml(c.name) + '</option>';
        }).join('');

        const cardsHtml = filtered.map(function (item) {
          const gloss = splitVocabGloss(item.phrase);
          const isSaved = activeTab === 'my' ? true : !!item.isSaved;
          return '<article class="card" style="display:flex;flex-direction:column;gap:10px">' +
            '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px">' +
              '<button data-speak-word="' + escapeHtml(item.phrase) + '" title="Nhấp để phát âm: ' + escapeHtml(gloss.en) + '" style="font-family:var(--font-display);font-size:17px;font-weight:600;color:var(--vocab-ink);background:var(--vocab-bg);padding:5px 11px;border-radius:8px;gap:7px;text-align:left">' +
                renderSvgIcon('volume-2', { width: 15, height: 15 }) +
                '<span>' + escapeHtml(gloss.en) + (gloss.vi ? '<span class="vocab-chip-gloss"> : ' + escapeHtml(gloss.vi) + '</span>' : '') + '</span>' +
              '</button>' +
              '<div style="display:flex;align-items:center;gap:4px;flex-shrink:0">' +
                '<button class="icon-btn" data-speak-word="' + escapeHtml(item.phrase) + '" title="Phát âm cụm từ">' + renderSvgIcon('volume-2', { width: 16, height: 16 }) + '</button>' +
                (activeTab === 'my'
                  ? '<button class="icon-btn ' + (item.mastered ? 'active' : '') + '" data-vocab-mastered="' + escapeHtml(item.id) + '" title="' + (item.mastered ? 'Đã thuộc' : 'Đánh dấu đã thuộc') + '">' + renderSvgIcon('check', { width: 16, height: 16 }) + '</button>' +
                    '<button class="icon-btn" data-vocab-delete="' + escapeHtml(item.id) + '" title="Xóa khỏi sổ tay">' + renderSvgIcon('trash-2', { width: 16, height: 16 }) + '</button>'
                  : '<button class="icon-btn ' + (isSaved ? 'active' : '') + '" data-vocab-toggle-sheet="' + escapeHtml(item.sentenceId) + '||' + escapeHtml(item.phrase) + '" title="' + (isSaved ? 'Đã lưu · Bấm để bỏ lưu' : 'Lưu vào Từ của tôi') + '">' + renderSvgIcon(isSaved ? 'bookmark-check' : 'plus', { width: 16, height: 16 }) + '</button>') +
              '</div>' +
            '</div>' +
            '<div style="font-size:14.5px;font-weight:500">' + escapeHtml(item.english) + '</div>' +
            (item.vietnamese ? '<div style="font-size:13.5px;color:var(--muted)">' + escapeHtml(item.vietnamese) + '</div>' : '') +
            '<div class="meta-line" style="margin-top:auto;padding-top:8px;border-top:1px solid var(--line)">' +
              '<span>' + escapeHtml(item.courseName) + '</span>' +
              (item.lessonName ? '<span aria-hidden="true">·</span><span>' + escapeHtml(item.lessonName) + '</span>' : '') +
              (activeTab === 'my' ? '<span aria-hidden="true">·</span><span>' + (item.mastered ? 'Đã thuộc' : 'Đang học') + '</span>' : '') +
            '</div>' +
          '</article>';
        }).join('');

        return '' +
          '<div class="section-header" style="flex-wrap:wrap">' +
            '<div>' +
              '<h1 style="font-size:26px;font-weight:700">Sổ tay từ vựng</h1>' +
              '<p class="section-subtitle tabular-nums">' + myItems.length + ' từ đã lưu · ' + sheetItems.length + ' từ vựng trọng tâm</p>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<button class="btn btn-outline btn-sm" data-route="flashcards">' + renderSvgIcon('layers', { width: 15, height: 15 }) + '<span>Flashcards</span></button>' +
              '<button id="vocab-practice-btn" class="btn btn-primary btn-sm">' + renderSvgIcon('headphones', { width: 15, height: 15 }) + '<span>Luyện nghe từ vựng</span></button>' +
              '<button id="vocab-export-csv" class="btn btn-outline btn-sm">' + renderSvgIcon('download', { width: 15, height: 15 }) + '<span>Xuất CSV</span></button>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px">' +
            '<div class="segmented">' +
              '<button class="segmented-btn ' + (activeTab === 'my' ? 'active' : '') + '" data-vocab-tab="my">Từ của tôi (' + myItems.length + ')</button>' +
              '<button class="segmented-btn ' + (activeTab === 'all' ? 'active' : '') + '" data-vocab-tab="all">Tất cả từ vựng (' + sheetItems.length + ')</button>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
              '<input id="vocab-search-input" class="text-input" type="search" placeholder="Tìm cụm từ hoặc câu..." value="' + escapeHtml(AppState.vocabSearch || '') + '" style="width:220px" />' +
              '<select id="vocab-course-select" class="select-input">' +
                '<option value="all">Tất cả khóa học</option>' + courseOpts +
              '</select>' +
            '</div>' +
          '</div>' +
          (activeTab === 'my'
            ? '<div style="margin-bottom:16px"><div class="segmented">' +
                '<button class="segmented-btn ' + (statusFilter === 'all' ? 'active' : '') + '" data-vocab-filter="all">Tất cả (' + myItems.length + ')</button>' +
                '<button class="segmented-btn ' + (statusFilter === 'unmastered' ? 'active' : '') + '" data-vocab-filter="unmastered">Chưa thuộc</button>' +
                '<button class="segmented-btn ' + (statusFilter === 'mastered' ? 'active' : '') + '" data-vocab-filter="mastered">Đã thuộc</button>' +
              '</div></div>'
            : '') +
          (filtered.length > 0
            ? '<div class="two-col-grid">' + cardsHtml + '</div>'
            : this.renderEmptyOrErrorState(
                activeTab === 'my' ? 'Chưa có cụm từ nào' : 'Không tìm thấy từ vựng phù hợp',
                activeTab === 'my'
                  ? 'Bấm vào từ vựng trọng tâm sau khi kiểm tra hoặc chuyển sang tab "Tất cả từ vựng" để thêm nhanh.'
                  : 'Thử xóa từ khóa tìm kiếm hoặc chọn khóa học khác.',
                activeTab === 'my' ? 'Xem tất cả từ vựng' : 'Khám phá khóa học',
                activeTab === 'my' ? 'switch-vocab-all' : 'go-courses'
              ));
      };

      UIEngine.renderFlashcards = function () {
        const myItems = VocabularyEngine.getAllItems();
        const sheetItems = VocabularyEngine.getAllSheetVocab();
        const useMy = (AppState.vocabTab || 'my') === 'my' && myItems.length > 0;
        const deck = useMy ? myItems : sheetItems;

        if (deck.length === 0) {
          return this.renderEmptyOrErrorState('Chưa có từ vựng để ôn Flashcards', 'Hãy thêm cột highlight word/vocab hoặc lưu từ vựng khi học.', 'Khám phá khóa học', 'go-courses');
        }

        const idx = Math.max(0, Math.min(deck.length - 1, AppState.flashcardIndex || 0));
        AppState.flashcardIndex = idx;
        const item = deck[idx];
        const gloss = splitVocabGloss(item.phrase);
        const flipped = !!AppState.flashcardFlipped;

        return '' +
          '<div class="section-header" style="flex-wrap:wrap">' +
            '<div>' +
              '<h1 style="font-size:26px;font-weight:700">Flashcards từ vựng</h1>' +
              '<p class="section-subtitle">Nhấp vào thẻ để lật xem nghĩa và câu ví dụ · Thẻ ' + (idx + 1) + '/' + deck.length + '</p>' +
            '</div>' +
            '<div class="segmented">' +
              '<button class="segmented-btn ' + (useMy ? 'active' : '') + '" data-fc-source="my">Từ của tôi (' + myItems.length + ')</button>' +
              '<button class="segmented-btn ' + (!useMy ? 'active' : '') + '" data-fc-source="all">Tất cả (' + sheetItems.length + ')</button>' +
            '</div>' +
          '</div>' +
          '<div class="flashcard-stage">' +
            '<div id="flashcard-card" class="flashcard-card" role="button" tabindex="0" aria-label="Lật thẻ từ vựng">' +
              '<span class="label-caps" style="color:var(--muted)">' + (flipped ? 'Mặt sau · Nghĩa & Ngữ cảnh' : 'Mặt trước · Cụm từ trọng tâm') + '</span>' +
              (flipped
                ? '<div style="font-family:var(--font-display);font-size:24px;font-weight:700;color:var(--p)">' + escapeHtml(gloss.vi || gloss.en) + '</div>' +
                  '<div style="font-size:16px;font-weight:500;max-width:52ch">' + escapeHtml(item.english) + '</div>' +
                  (item.vietnamese ? '<div style="font-size:14px;color:var(--muted);max-width:52ch">' + escapeHtml(item.vietnamese) + '</div>' : '')
                : '<div style="font-family:var(--font-display);font-size:28px;font-weight:700;color:var(--ink)">' + escapeHtml(gloss.en) + '</div>' +
                  '<div class="meta-line"><span>' + escapeHtml(item.courseName) + '</span>' + (item.lessonName ? '<span>·</span><span>' + escapeHtml(item.lessonName) + '</span>' : '') + '</div>') +
              '<div style="display:flex;gap:8px;margin-top:8px">' +
                '<button class="btn btn-soft btn-sm" data-speak-word="' + escapeHtml(item.phrase) + '">' + renderSvgIcon('volume-2', { width: 15, height: 15 }) + '<span>Phát âm từ</span></button>' +
                '<button class="btn btn-outline btn-sm" data-play-sentence-id="' + escapeHtml(item.sentenceId) + '">' + renderSvgIcon('headphones', { width: 15, height: 15 }) + '<span>Nghe cả câu</span></button>' +
              '</div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
              '<button id="fc-prev-btn" class="btn btn-outline" ' + (idx === 0 ? 'disabled style="opacity:0.45"' : '') + '>' + renderSvgIcon('arrow-left', { width: 16, height: 16 }) + '<span>Thẻ trước</span></button>' +
              '<div style="display:flex;gap:8px">' +
                '<button id="fc-shuffle-btn" class="btn btn-outline btn-sm">' + renderSvgIcon('refresh-cw', { width: 14, height: 14 }) + '<span>Ngẫu nhiên</span></button>' +
                (useMy
                  ? '<button id="fc-mastered-btn" class="btn ' + (item.mastered ? 'btn-primary' : 'btn-outline-primary') + ' btn-sm" data-vocab-mastered="' + escapeHtml(item.id) + '">' + renderSvgIcon('check', { width: 14, height: 14 }) + '<span>' + (item.mastered ? 'Đã thuộc' : 'Đánh dấu thuộc') + '</span></button>'
                  : '') +
              '</div>' +
              '<button id="fc-next-btn" class="btn btn-primary" ' + (idx >= deck.length - 1 ? 'disabled style="opacity:0.45"' : '') + '><span>Thẻ tiếp</span>' + renderSvgIcon('arrow-right', { width: 16, height: 16 }) + '</button>' +
            '</div>' +
          '</div>';
      };

      UIEngine.renderStatistics = function () {
        const summary = StatisticsEngine.getSummary();
        const days = StatisticsEngine.getLast7Days();
        const maxSent = Math.max(10, Math.max.apply(null, days.map(function (d) { return d.sentences; })));
        const topWrong = StatisticsEngine.getTopWrongWords(10);

        const barW = 34;
        const gap = 36;
        const barsSvg = days.map(function (d, i) {
          const x = 48 + i * (barW + gap);
          const h = Math.round((d.sentences / maxSent) * 140);
          const y = 170 - h;
          return '<g>' +
            '<rect x="' + x + '" y="' + y + '" width="' + barW + '" height="' + Math.max(2, h) + '" rx="6" fill="var(--p)" opacity="' + (d.sentences > 0 ? '0.9' : '0.2') + '"></rect>' +
            '<text x="' + (x + barW / 2) + '" y="' + (y - 6) + '" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--font-mono)">' + (d.sentences > 0 ? d.sentences : '') + '</text>' +
            '<text x="' + (x + barW / 2) + '" y="192" text-anchor="middle" font-size="12" fill="var(--muted)">' + d.label + '</text>' +
          '</g>';
        }).join('');

        const linePoints = [];
        const dotsSvg = days.map(function (d, i) {
          const x = 65 + i * 70;
          const acc = d.accuracy !== null ? d.accuracy : 0;
          const y = 170 - Math.round((acc / 100) * 140);
          if (d.accuracy !== null) {
            linePoints.push(x + ',' + y);
          }
          return '<g>' +
            (d.accuracy !== null
              ? '<circle cx="' + x + '" cy="' + y + '" r="5" fill="var(--p)" stroke="var(--surface)" stroke-width="2"></circle>' +
                '<text x="' + x + '" y="' + (y - 10) + '" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--font-mono)">' + acc + '%</text>'
              : '') +
            '<text x="' + x + '" y="192" text-anchor="middle" font-size="12" fill="var(--muted)">' + d.label + '</text>' +
          '</g>';
        }).join('');

        const polylineSvg = linePoints.length >= 2
          ? '<polyline fill="none" stroke="var(--p)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' + linePoints.join(' ') + '"></polyline>'
          : '';

        const wrongHtml = topWrong.length > 0
          ? '<div style="display:flex;flex-wrap:wrap;gap:8px">' + topWrong.map(function (p) {
              return '<button class="vocab-action-btn" data-speak-word="' + escapeHtml(p[0]) + '">' +
                renderSvgIcon('volume-2', { width: 14, height: 14 }) +
                '<span>' + escapeHtml(p[0]) + ' · ' + p[1] + ' lần</span>' +
              '</button>';
            }).join('') + '</div>'
          : '<p style="font-size:14px;color:var(--muted)">Chưa có dữ liệu từ viết sai.</p>';

        const courseRows = AppState.data.courses.map(function (c) {
          const st = UIEngine.getCourseStats(c);
          return '<div>' +
            '<div style="display:flex;justify-content:space-between;font-size:14px;margin-bottom:6px">' +
              '<span style="font-weight:600">' + escapeHtml(c.name) + '</span>' +
              '<span class="tabular-nums" style="color:var(--muted)">' + st.completed + '/' + st.total + ' câu (' + st.pct + '%)</span>' +
            '</div>' +
            '<div class="bar"><i style="width:' + st.pct + '%"></i></div>' +
          '</div>';
        }).join('');

        const accDisplay = summary.avgAccuracy !== null ? summary.avgAccuracy + '%' : '—';
        const firstAccText = summary.avgFirstAccuracy !== null ? 'Đúng lần đầu TB: ' + summary.avgFirstAccuracy + '%' : 'Chưa có câu kiểm tra';

        return '' +
          '<div class="section-header">' +
            '<div>' +
              '<h1 style="font-size:26px;font-weight:700">Thống kê học tập</h1>' +
              '<p class="section-subtitle">Tổng hợp trực tiếp từ lịch sử luyện nghe trên trình duyệt</p>' +
            '</div>' +
          '</div>' +
          '<div class="stats-kpi-grid">' +
            '<div class="kpi-card"><div class="kpi-label">Câu đã luyện / Lượt nộp</div><div class="kpi-value tabular-nums">' + summary.practicedTotal + ' / ' + summary.attemptsTotal + '</div><div class="kpi-sub">Hoàn thành ' + summary.completedSentences + ' câu</div></div>' +
            '<div class="kpi-card"><div class="kpi-label">Độ chính xác TB</div><div class="kpi-value tabular-nums">' + accDisplay + '</div><div class="kpi-sub">' + firstAccText + '</div></div>' +
            '<div class="kpi-card"><div class="kpi-label">Tổng thời gian học</div><div class="kpi-value tabular-nums">' + formatHoursMinutes(summary.totalTimeSec) + '</div><div class="kpi-sub">Trung bình ' + summary.avgReplays + ' lượt nghe / câu</div></div>' +
            '<div class="kpi-card"><div class="kpi-label">Từ vựng & Hoàn thành</div><div class="kpi-value tabular-nums">' + summary.vocabCount + ' từ</div><div class="kpi-sub">' + summary.completionRate + '% toàn bộ khóa học</div></div>' +
          '</div>' +
          '<div class="charts-grid">' +
            '<div class="card">' +
              '<h3 style="font-size:16px;margin-bottom:4px">Hoạt động 7 ngày gần nhất</h3>' +
              '<p style="font-size:13px;color:var(--muted);margin-bottom:14px">Số câu riêng biệt đã luyện mỗi ngày</p>' +
              '<svg class="chart-svg" viewBox="0 0 540 205">' +
                '<line x1="36" y1="30" x2="520" y2="30" stroke="var(--line)" stroke-dasharray="4 4"></line>' +
                '<line x1="36" y1="100" x2="520" y2="100" stroke="var(--line)" stroke-dasharray="4 4"></line>' +
                '<line x1="36" y1="170" x2="520" y2="170" stroke="var(--line)"></line>' +
                '<text x="28" y="34" text-anchor="end" font-size="11" fill="var(--muted)">' + maxSent + '</text>' +
                '<text x="28" y="104" text-anchor="end" font-size="11" fill="var(--muted)">' + Math.round(maxSent / 2) + '</text>' +
                '<text x="28" y="174" text-anchor="end" font-size="11" fill="var(--muted)">0</text>' +
                barsSvg +
              '</svg>' +
            '</div>' +
            '<div class="card">' +
              '<h3 style="font-size:16px;margin-bottom:4px">Xu hướng độ chính xác</h3>' +
              '<p style="font-size:13px;color:var(--muted);margin-bottom:14px">Tỷ lệ chính xác trung bình theo ngày</p>' +
              '<svg class="chart-svg" viewBox="0 0 540 205">' +
                '<line x1="36" y1="30" x2="520" y2="30" stroke="var(--line)" stroke-dasharray="4 4"></line>' +
                '<line x1="36" y1="100" x2="520" y2="100" stroke="var(--line)" stroke-dasharray="4 4"></line>' +
                '<line x1="36" y1="170" x2="520" y2="170" stroke="var(--line)"></line>' +
                '<text x="30" y="34" text-anchor="end" font-size="11" fill="var(--muted)">100%</text>' +
                '<text x="30" y="104" text-anchor="end" font-size="11" fill="var(--muted)">50%</text>' +
                '<text x="30" y="174" text-anchor="end" font-size="11" fill="var(--muted)">0%</text>' +
                polylineSvg + dotsSvg +
              '</svg>' +
            '</div>' +
          '</div>' +
          '<div class="two-col-grid">' +
            '<div class="card">' +
              '<h3 style="font-size:16px;margin-bottom:14px">Tiến độ theo khóa học</h3>' +
              '<div style="display:flex;flex-direction:column;gap:14px">' + courseRows + '</div>' +
            '</div>' +
            '<div class="card">' +
              '<h3 style="font-size:16px;margin-bottom:14px">Các từ thường xuyên viết sai</h3>' +
              wrongHtml +
            '</div>' +
          '</div>';
      };

      UIEngine.renderSettingsGroupsHTML = function (compact) {
        const s = AppState.settings;
        const voiceOpts = AppState.audio.voices.length > 0
          ? AppState.audio.voices.map(function (v) {
              return '<option value="' + escapeHtml(v.voiceURI) + '" ' + (s.voiceURI === v.voiceURI ? 'selected' : '') + '>' + escapeHtml(v.name + ' (' + v.lang + ')') + '</option>';
            }).join('')
          : '<option value="">Mặc định trình duyệt (en-US)</option>';

        const toggleRow = function (key, title, desc) {
          return '<div class="setting-row">' +
            '<div><div class="setting-title">' + title + '</div><div class="setting-desc">' + desc + '</div></div>' +
            '<label class="switch"><input type="checkbox" data-setting-toggle="' + key + '" ' + (s[key] ? 'checked' : '') + ' /><span class="switch-slider"></span></label>' +
          '</div>';
        };

        const audioGroup =
          '<div class="card" style="padding:20px">' +
            '<h3 style="font-size:16px;margin-bottom:12px">1. Âm thanh (Audio)</h3>' +
            '<div class="setting-row">' +
              '<div><div class="setting-title">Giọng phát âm</div><div class="setting-desc">Tự động nhận diện giọng tiếng Anh trên thiết bị</div></div>' +
              '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
                '<select class="select-input" data-setting-select="voiceURI" style="max-width:220px">' + voiceOpts + '</select>' +
                '<button id="voice-preview-btn" class="btn btn-outline btn-sm" title="Nghe thử giọng đọc hiện tại">' + renderSvgIcon('volume-2', { width: 15, height: 15 }) + '<span>Nghe thử</span></button>' +
              '</div>' +
            '</div>' +
            '<div class="setting-row">' +
              '<div><div class="setting-title">Tốc độ phát âm: <span id="rate-display" class="mono">' + Number(s.rate).toFixed(2) + 'x</span></div><div class="setting-desc">Điều chỉnh từ 0.50x đến 1.50x</div></div>' +
              '<input type="range" min="0.5" max="1.5" step="0.05" value="' + s.rate + '" data-setting-range="rate" style="width:160px;accent-color:var(--p)" />' +
            '</div>' +
            '<div class="setting-row">' +
              '<div><div class="setting-title">Cao độ giọng (Pitch): <span id="pitch-display" class="mono">' + Number(s.pitch || 1.0).toFixed(2) + '</span></div><div class="setting-desc">Điều chỉnh tông giọng từ 0.70 đến 1.30</div></div>' +
              '<input type="range" min="0.7" max="1.3" step="0.05" value="' + (s.pitch || 1.0) + '" data-setting-range="pitch" style="width:160px;accent-color:var(--p)" />' +
            '</div>' +
            '<div class="setting-row">' +
              '<div><div class="setting-title">Khoảng nghỉ lặp câu: <span id="repeat-delay-display" class="mono">' + Number(s.repeatDelayMs || 650) + 'ms</span></div><div class="setting-desc">Thời gian nghỉ giữa các lần tự động phát lặp</div></div>' +
              '<input type="range" min="300" max="2000" step="50" value="' + (s.repeatDelayMs || 650) + '" data-setting-range="repeatDelayMs" style="width:160px;accent-color:var(--p)" />' +
            '</div>' +
            '<div class="setting-row">' +
              '<div><div class="setting-title">Số lần phát tự động mỗi lượt</div><div class="setting-desc">Áp dụng khi chuyển sang câu mới</div></div>' +
              '<select class="select-input" data-setting-number="autoPlayCount">' +
                '<option value="1" ' + (Number(s.autoPlayCount) === 1 ? 'selected' : '') + '>1 lần</option>' +
                '<option value="2" ' + (Number(s.autoPlayCount) === 2 ? 'selected' : '') + '>2 lần</option>' +
                '<option value="3" ' + (Number(s.autoPlayCount) === 3 ? 'selected' : '') + '>3 lần</option>' +
                '<option value="0" ' + (Number(s.autoPlayCount) === 0 ? 'selected' : '') + '>Lặp liên tục</option>' +
              '</select>' +
            '</div>' +
            toggleRow('autoPlay', 'Tự động phát âm khi chuyển câu', 'Phát audio ngay khi chuyển sang câu tiếp theo') +
          '</div>';

        const learningGroup =
          '<div class="card" style="padding:20px">' +
            '<h3 style="font-size:16px;margin-bottom:12px">2. Trải nghiệm học tập</h3>' +
            '<div class="setting-row">' +
              '<div><div class="setting-title">Mục tiêu câu mỗi ngày: <span id="daily-goal-display" class="mono">' + Number(s.dailyGoal || 20) + ' câu</span></div><div class="setting-desc">Theo dõi tiến độ hằng ngày ở Trang chủ</div></div>' +
              '<input type="range" min="5" max="200" step="5" value="' + (s.dailyGoal || 20) + '" data-setting-range="dailyGoal" style="width:160px;accent-color:var(--p)" />' +
            '</div>' +
            toggleRow('revealAfterWrong', 'Hiện đáp án đầy đủ ngay khi sai', 'Nếu tắt, hệ thống chỉ báo lỗi để bạn tự nghe lại và sửa') +
            toggleRow('ignoreCase', 'Bỏ qua chữ hoa, chữ thường', 'Chấp nhận đáp án không phân biệt hoa/thường') +
            toggleRow('strictMode', 'Kiểm tra nghiêm ngặt dấu câu', 'Bắt buộc đúng chính xác dấu câu và viết hoa') +
            toggleRow('highlightVocabulary', 'Highlight từ vựng trọng tâm', 'Làm nổi bật cụm từ cột vocabulary sau khi kiểm tra') +
            toggleRow('liveFeedback', 'Phản hồi tức thời khi đang gõ', 'Đánh dấu đỏ ngay nếu ký tự đang gõ lệch đáp án') +
            toggleRow('allowPaste', 'Cho phép dán văn bản (Paste)', 'Cho phép Ctrl+V vào ô nhập đáp án') +
            toggleRow('autoNext', 'Tự động chuyển câu khi đúng', 'Tự chuyển sang câu tiếp theo sau 2 giây khi đúng 100%') +
            toggleRow('showTranslation', 'Hiển thị nghĩa tiếng Việt mặc định', 'Luôn hiện nghĩa tiếng Việt trong màn hình luyện nghe') +
            toggleRow('autoSave', 'Tự động lưu tiến độ', 'Lưu tiến trình và phiên đang học vào Local Storage') +
          '</div>';

        if (compact) return audioGroup + learningGroup;

        const appearanceGroup =
          '<div class="card" style="padding:20px">' +
            '<h3 style="font-size:16px;margin-bottom:12px">3. Giao diện</h3>' +
            '<div class="setting-row">' +
              '<div><div class="setting-title">Chế độ giao diện</div><div class="setting-desc">Nền kem sáng dịu hoặc nền tối dịu mắt</div></div>' +
              '<select class="select-input" data-setting-select="theme">' +
                '<option value="light" ' + (s.theme === 'light' ? 'selected' : '') + '>Sáng (Light Mode)</option>' +
                '<option value="dark" ' + (s.theme === 'dark' ? 'selected' : '') + '>Tối (Dark Mode)</option>' +
              '</select>' +
            '</div>' +
            toggleRow('showShortcuts', 'Hiển thị nhãn phím tắt trên nút', 'Hiện [Ctrl], [Alt], [Esc], [Enter] trên thanh điều khiển') +
          '</div>';

        const shortcutsGroup =
          '<div class="card" style="padding:20px">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">' +
              '<h3 style="font-size:16px">4. Phím tắt</h3>' +
              '<button id="reset-shortcuts-btn" class="btn btn-outline btn-sm">Khôi phục mặc định</button>' +
            '</div>' +
            this.renderShortcutsListHTML(true) +
          '</div>';

        const lastSyncLabel = AppState.data.lastSyncAt
          ? new Date(AppState.data.lastSyncAt).toLocaleString('vi-VN')
          : 'Chưa đồng bộ trực tuyến';

        const dataGroup =
          '<div class="card" style="padding:20px">' +
            '<h3 style="font-size:16px;margin-bottom:6px">5. Quản lý dữ liệu</h3>' +
            '<p style="font-size:13px;color:var(--muted);margin-bottom:12px">Lần cập nhật dữ liệu gần nhất: <strong>' + escapeHtml(lastSyncLabel) + '</strong></p>' +
            '<div class="setting-row" style="margin-bottom:12px">' +
              '<div><div class="setting-title">Chế độ nhập file JSON</div><div class="setting-desc">Chọn gộp vào tiến độ hiện tại hoặc ghi đè toàn bộ</div></div>' +
              '<select id="import-mode-select" class="select-input">' +
                '<option value="merge" ' + (AppState.ui.importMode === 'merge' ? 'selected' : '') + '>Gộp (Merge)</option>' +
                '<option value="overwrite" ' + (AppState.ui.importMode === 'overwrite' ? 'selected' : '') + '>Ghi đè (Overwrite)</option>' +
              '</select>' +
            '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
              '<button id="data-refresh-sheets" class="btn btn-primary btn-sm">' + renderSvgIcon('refresh-cw', { width: 15, height: 15 }) + '<span>Làm mới dữ liệu</span></button>' +
              '<button id="data-export-json" class="btn btn-outline btn-sm">' + renderSvgIcon('download', { width: 15, height: 15 }) + '<span>Xuất tiến độ (JSON)</span></button>' +
              '<label class="btn btn-outline btn-sm" style="cursor:pointer">' + renderSvgIcon('upload', { width: 15, height: 15 }) + '<span>Nhập dữ liệu (JSON)</span><input id="data-import-json" type="file" accept=".json,application/json" style="display:none" /></label>' +
              '<button id="data-reset-all" class="btn btn-danger btn-sm">' + renderSvgIcon('trash-2', { width: 15, height: 15 }) + '<span>Xóa lịch sử học tập</span></button>' +
            '</div>' +
          '</div>';

        return audioGroup + learningGroup + appearanceGroup + shortcutsGroup + dataGroup;
      };

      UIEngine.renderSettingsView = function () {
        return '' +
          '<div class="section-header">' +
            '<div>' +
              '<h1 style="font-size:26px;font-weight:700">Cài đặt</h1>' +
              '<p class="section-subtitle">Tùy chỉnh giọng đọc, trải nghiệm nghe chép, phím tắt và sao lưu dữ liệu</p>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:20px;max-width:860px">' +
            this.renderSettingsGroupsHTML(false) +
          '</div>';
      };

      UIEngine.renderShortcutsListHTML = function (editable) {
        const labels = {
          playAudio: 'Phát âm / nghe lại',
          checkAnswer: 'Kiểm tra đáp án / Tiếp tục',
          revealAnswer: 'Hiện hoặc ẩn đáp án',
          retrySentence: 'Làm lại câu hiện tại',
          nextSentence: 'Câu tiếp theo',
          prevSentence: 'Câu trước đó',
          hint: 'Gợi ý từ hiện tại',
          slowAudio: 'Phát chậm 0.75x',
          toggleAutoNext: 'Bật / tắt Auto Next',
          toggleTranslation: 'Hiện hoặc ẩn nghĩa tiếng Việt',
          toggleBookmark: 'Lưu câu hiện tại',
          togglePause: 'Tạm dừng bài học',
          toggleFocus: 'Focus mode'
        };
        const sc = AppState.settings.shortcuts || DEFAULT_SHORTCUTS;
        return Object.keys(labels).map(function (k) {
          return '<div class="setting-row">' +
            '<div class="setting-title">' + labels[k] + '</div>' +
            (editable
              ? '<button class="kbd-key" style="padding:6px 12px;font-size:12px;cursor:pointer" data-rebind-shortcut="' + k + '" title="Bấm để đổi phím tắt">' + escapeHtml(sc[k]) + '</button>'
              : '<span class="kbd-key" style="padding:5px 10px;font-size:12px">' + escapeHtml(sc[k]) + '</span>') +
          '</div>';
        }).join('');
      };

      UIEngine.openQuickSettings = function () {
        const modal = document.getElementById('settings-modal');
        document.getElementById('settings-modal-body').innerHTML = this.renderSettingsGroupsHTML(true);
        modal.classList.remove('hidden');
        refreshIcons();
      };

      UIEngine.openShortcutsModal = function () {
        const modal = document.getElementById('shortcuts-modal');
        document.getElementById('shortcuts-modal-body').innerHTML = this.renderShortcutsListHTML(false);
        modal.classList.remove('hidden');
        refreshIcons();
      };

      UIEngine.openDrawer = function () {
        const drawer = document.getElementById('sentence-drawer');
        const grid = document.getElementById('drawer-grid');
        const txt = document.getElementById('drawer-progress-text');
        const s = AppState.session;
        const doneCount = Object.values(s.checked).filter(function (c) { return c.result && c.result.isPerfect; }).length;
        txt.textContent = 'Đã hoàn thành ' + doneCount + '/' + s.sentences.length + ' câu';

        grid.innerHTML = s.sentences.map(function (sent, idx) {
          const c = s.checked[sent.id];
          let cls = '';
          if (idx === s.sentenceIndex) cls = 'current';
          else if (c && c.result) cls = c.result.isPerfect ? 'correct' : 'wrong';
          return '<button class="num-cell ' + cls + '" data-jump-sentence="' + idx + '">' + (idx + 1) + '</button>';
        }).join('');

        drawer.classList.remove('hidden');
      };

      UIEngine.openLightbox = function (src) {
        const box = document.getElementById('image-lightbox');
        document.getElementById('lightbox-img').src = src;
        box.classList.remove('hidden');
      };

      /* =========================================
         15. KEYBOARD SHORTCUTS & EVENT LISTENERS
      ========================================= */
      const ShortcutManager = {
        listeningKeyFor: null,
        soloCandidate: null,
        comboUsed: false,
        formatCombo(e) {
          if (e.key === 'Control' || e.key === 'Alt' || e.key === 'Shift') return e.key;
          const parts = [];
          if (e.ctrlKey) parts.push('Control');
          if (e.altKey) parts.push('Alt');
          if (e.shiftKey) parts.push('Shift');
          const keyName = e.key.length === 1 ? e.key.toLowerCase() : e.key;
          parts.push(keyName);
          return parts.join('+');
        },
        isAnyModalOpen() {
          const ids = ['settings-modal', 'shortcuts-modal', 'confirm-modal', 'sentence-drawer', 'image-lightbox'];
          return ids.some(function (id) {
            const el = document.getElementById(id);
            return el && !el.classList.contains('hidden');
          });
        },
        isNonDictationInput(target) {
          if (!target) return false;
          if (target.id === 'sentence-note-input' || target.id === 'global-search-input') return true;
          if (target.tagName === 'TEXTAREA' && target.id !== 'expert-dictation-input') return true;
          if (target.tagName === 'INPUT' && target.id !== 'smart-master-input') return true;
          return false;
        },
        init() {
          const self = this;
          document.addEventListener('keydown', function (e) {
            if (e.isComposing || e.keyCode === 229) return;

            // Rebinding shortcut in Settings
            if (self.listeningKeyFor) {
              e.preventDefault();
              const combo = self.formatCombo(e);
              AppState.settings.shortcuts[self.listeningKeyFor] = combo;
              StorageService.saveSettings();
              self.listeningKeyFor = null;
              showToast('Đã cập nhật phím tắt', 'Phím mới: ' + combo);
              UIEngine.render();
              return;
            }

            if (e.key === 'Escape') {
              const ids = ['image-lightbox', 'confirm-modal', 'shortcuts-modal', 'settings-modal', 'sentence-drawer'];
              for (let i = 0; i < ids.length; i++) {
                const m = document.getElementById(ids[i]);
                if (m && !m.classList.contains('hidden')) {
                  m.classList.add('hidden');
                  return;
                }
              }
            }

            if (e.key === 'Control' || e.key === 'Alt') {
              if (!e.repeat) {
                self.soloCandidate = e.key;
                self.comboUsed = false;
              }
              return;
            }

            if (self.soloCandidate) {
              self.comboUsed = true;
            }

            if (AppState.currentView !== 'dictation') return;
            if (self.isAnyModalOpen()) return;
            if (self.isNonDictationInput(e.target)) return;

            const sc = Object.assign({}, DEFAULT_SHORTCUTS, AppState.settings.shortcuts || {});
            const pressed = self.formatCombo(e);

            if (pressed === sc.checkAnswer && !e.shiftKey) {
              e.preventDefault();
              const primaryBtn = document.getElementById('dock-primary-btn');
              if (primaryBtn && primaryBtn.getAttribute('data-primary-mode') === 'next') {
                DictationEngine.nextSentence();
              } else {
                DictationEngine.checkCurrentAnswer();
              }
            } else if (pressed === sc.retrySentence) {
              e.preventDefault();
              DictationEngine.retryCurrentSentence();
            } else if (pressed === sc.nextSentence) {
              e.preventDefault();
              DictationEngine.nextSentence();
            } else if (pressed === sc.prevSentence) {
              e.preventDefault();
              DictationEngine.prevSentence();
            } else if (pressed === sc.hint) {
              e.preventDefault();
              HintEngine.applyNextHint();
            } else if (pressed === sc.slowAudio) {
              e.preventDefault();
              AudioEngine.slowReplay();
            } else if (pressed === sc.toggleAutoNext) {
              e.preventDefault();
              SettingsManager.updateSetting('autoNext', !AppState.settings.autoNext);
            } else if (pressed === sc.toggleTranslation) {
              e.preventDefault();
              SettingsManager.updateSetting('showTranslation', !AppState.settings.showTranslation);
            } else if (pressed === sc.toggleBookmark) {
              e.preventDefault();
              const sent = DictationEngine.getCurrentSentence();
              if (sent) ReviewEngine.toggleBookmark(sent.id);
            } else if (pressed === sc.togglePause) {
              e.preventDefault();
              TimerManager.togglePause();
            } else if (pressed === sc.toggleFocus) {
              e.preventDefault();
              AppState.focusMode = !AppState.focusMode;
              document.body.classList.toggle('focus-mode', AppState.focusMode);
              UIEngine.renderWorkspaceTopbarOnly();
            }
          });

          document.addEventListener('keyup', function (e) {
            if (AppState.currentView !== 'dictation') return;
            if (self.listeningKeyFor) return;
            if (self.isAnyModalOpen()) return;
            if (self.isNonDictationInput(e.target)) return;
            if (e.key !== 'Control' && e.key !== 'Alt') return;
            if (self.soloCandidate === e.key && !self.comboUsed) {
              const sc = Object.assign({}, DEFAULT_SHORTCUTS, AppState.settings.shortcuts || {});
              if (e.key === sc.playAudio) {
                e.preventDefault();
                AudioEngine.speakSentence(false);
              } else if (e.key === sc.revealAnswer) {
                e.preventDefault();
                DictationEngine.toggleRevealAnswer();
              }
            }
            self.soloCandidate = null;
            self.comboUsed = false;
          });
        }
      };

      function bindGlobalEvents() {
        // Sidebar toggle & Theme & Header Settings
        document.getElementById('sidebar-toggle-btn').addEventListener('click', function () {
          AppState.settings.sidebarCollapsed = !AppState.settings.sidebarCollapsed;
          StorageService.saveSettings();
          UIEngine.updateNavActiveStates();
        });
        document.getElementById('theme-toggle-btn').addEventListener('click', function () {
          SettingsManager.toggleTheme();
          if (AppState.currentView === 'courses' || AppState.currentView === 'home' || AppState.currentView === 'settings') {
            UIEngine.render();
          }
        });
        document.getElementById('header-settings-btn').addEventListener('click', function () {
          Router.navigate('settings');
        });
        document.getElementById('brand-home-link').addEventListener('click', function (e) {
          e.preventDefault();
          Router.navigate('home');
        });

        // Global Search
        const searchInput = document.getElementById('global-search-input');
        const searchDrop = document.getElementById('global-search-dropdown');
        searchInput.addEventListener('input', function () {
          const q = searchInput.value.trim().toLowerCase();
          if (!q) {
            searchDrop.style.display = 'none';
            searchDrop.innerHTML = '';
            return;
          }
          const matches = [];
          AppState.data.courses.forEach(function (c) {
            if (c.name.toLowerCase().indexOf(q) !== -1) {
              matches.push({ type: 'course', courseId: c.id, title: c.name, sub: c.totalLessons + ' bài học · ' + c.totalSentences + ' câu' });
            }
            c.lessons.forEach(function (l) {
              if (l.name.toLowerCase().indexOf(q) !== -1) {
                matches.push({ type: 'lesson', courseId: c.id, lessonId: l.id, title: l.name, sub: c.name + ' · ' + l.totalSentences + ' câu' });
              }
            });
          });
          if (matches.length === 0) {
            searchDrop.innerHTML = '<div style="padding:12px;font-size:13px;color:var(--muted)">Không tìm thấy kết quả phù hợp.</div>';
          } else {
            searchDrop.innerHTML = matches.slice(0, 10).map(function (m) {
              return '<button class="search-item" data-search-type="' + m.type + '" data-course-id="' + escapeHtml(m.courseId) + '" data-lesson-id="' + escapeHtml(m.lessonId || '') + '">' +
                '<div><div class="search-item-title">' + escapeHtml(m.title) + '</div><div class="search-item-sub">' + escapeHtml(m.sub) + '</div></div>' +
                '<span style="color:var(--muted);display:inline-flex">' + renderSvgIcon('arrow-up-right', { width: 15, height: 15 }) + '</span>' +
              '</button>';
            }).join('');
          }
          searchDrop.style.display = 'block';
        });
        document.addEventListener('click', function (e) {
          if (!e.target.closest('.header-search-wrap')) {
            searchDrop.style.display = 'none';
          }
        });

        // Modals & Drawer close handlers
        document.getElementById('drawer-close-btn').addEventListener('click', function () {
          document.getElementById('sentence-drawer').classList.add('hidden');
        });
        document.getElementById('sentence-drawer').addEventListener('click', function (e) {
          if (e.target.id === 'sentence-drawer') e.target.classList.add('hidden');
        });
        ['settings-modal-close', 'settings-modal-done'].forEach(function (id) {
          document.getElementById(id).addEventListener('click', function () {
            document.getElementById('settings-modal').classList.add('hidden');
          });
        });
        ['shortcuts-modal-close', 'shortcuts-modal-done'].forEach(function (id) {
          document.getElementById(id).addEventListener('click', function () {
            document.getElementById('shortcuts-modal').classList.add('hidden');
          });
        });
        document.getElementById('lightbox-close').addEventListener('click', function () {
          document.getElementById('image-lightbox').classList.add('hidden');
        });
        document.getElementById('image-lightbox').addEventListener('click', function (e) {
          if (e.target.id === 'image-lightbox') e.target.classList.add('hidden');
        });

        // Mobile virtual keyboard visibility toggle
        function updateKeyboardBodyClass() {
          const isMobile = window.innerWidth <= 600;
          const active = document.activeElement;
          const isDictInput = active && (active.id === 'smart-master-input' || active.id === 'expert-dictation-input');
          const vv = window.visualViewport;
          const shrunk = vv ? (window.innerHeight - vv.height > 150) : false;
          document.body.classList.toggle('keyboard-open', !!(isMobile && (shrunk || isDictInput)));
        }
        if (window.visualViewport) {
          window.visualViewport.addEventListener('resize', updateKeyboardBodyClass);
        }
        document.addEventListener('focusin', updateKeyboardBodyClass);
        document.addEventListener('focusout', function () {
          setTimeout(updateKeyboardBodyClass, 60);
        });

        // Persist elapsed learning time & active session before page close/reload
        window.addEventListener('pagehide', function () {
          if (AppState.session.sentences && AppState.session.sentences.length > 0) {
            const deltaSec = Math.max(0, (AppState.session.elapsedTime || 0) - (AppState.session.lastRecordedTime || 0));
            if (deltaSec > 0) {
              StatisticsEngine.recordTime(deltaSec);
              AppState.session.lastRecordedTime = AppState.session.elapsedTime || 0;
            }
            StorageService.flushSaveActiveSession();
          }
        });

        // Delegated Click Handlers across App
        document.addEventListener('click', function (e) {
          const target = e.target;

          const searchItem = target.closest('[data-search-type]');
          if (searchItem) {
            searchDrop.style.display = 'none';
            searchInput.value = '';
            const t = searchItem.getAttribute('data-search-type');
            const cId = searchItem.getAttribute('data-course-id');
            const lId = searchItem.getAttribute('data-lesson-id');
            if (t === 'course') Router.navigate('course-detail', { courseId: cId });
            else DictationEngine.startLesson(cId, lId, true);
            return;
          }

          const routeEl = target.closest('[data-route]');
          if (routeEl) {
            Router.navigate(routeEl.getAttribute('data-route'));
            return;
          }

          const openCourseBtn = target.closest('[data-open-course]') || target.closest('.course-card[data-course-id]');
          if (openCourseBtn) {
            const cId = openCourseBtn.getAttribute('data-open-course') || openCourseBtn.getAttribute('data-course-id');
            Router.navigate('course-detail', { courseId: cId });
            return;
          }

          const startLessonBtn = target.closest('[data-start-lesson]');
          if (startLessonBtn) {
            const parts = startLessonBtn.getAttribute('data-start-lesson').split('|');
            DictationEngine.startLesson(parts[0], parts[1], parts[2] === '1');
            return;
          }

          const lFilterBtn = target.closest('[data-lesson-filter]');
          if (lFilterBtn) {
            AppState.courseFilter = lFilterBtn.getAttribute('data-lesson-filter');
            UIEngine.render();
            return;
          }

          const jumpBtn = target.closest('[data-jump-sentence]');
          if (jumpBtn) {
            document.getElementById('sentence-drawer').classList.add('hidden');
            DictationEngine.goToSentence(Number(jumpBtn.getAttribute('data-jump-sentence')));
            return;
          }

          const speedPill = target.closest('[data-quick-rate]');
          if (speedPill) {
            const r = Number(speedPill.getAttribute('data-quick-rate'));
            SettingsManager.updateSetting('rate', r);
            const rateDisp = document.getElementById('rate-display');
            if (rateDisp) rateDisp.textContent = r.toFixed(2) + 'x';
            return;
          }

          const speakWordEl = target.closest('[data-speak-word]');
          if (speakWordEl) {
            AudioEngine.speakVocab(speakWordEl.getAttribute('data-speak-word'));
            return;
          }

          const saveVocabBtn = target.closest('[data-save-vocab]');
          if (saveVocabBtn) {
            const sent = DictationEngine.getCurrentSentence();
            if (sent) VocabularyEngine.toggleSave(sent, saveVocabBtn.getAttribute('data-save-vocab'));
            return;
          }

          const reviewTabBtn = target.closest('[data-review-tab]');
          if (reviewTabBtn) {
            AppState.reviewTab = reviewTabBtn.getAttribute('data-review-tab');
            UIEngine.render();
            return;
          }

          const startRevBtn = target.closest('[data-start-review]');
          if (startRevBtn) {
            ReviewEngine.startReviewSession(startRevBtn.getAttribute('data-start-review'));
            return;
          }

          const toggleBmBtn = target.closest('[data-toggle-bookmark]');
          if (toggleBmBtn) {
            ReviewEngine.toggleBookmark(toggleBmBtn.getAttribute('data-toggle-bookmark'));
            return;
          }

          const rmMistakeBtn = target.closest('[data-remove-mistake]');
          if (rmMistakeBtn) {
            ReviewEngine.removeMistake(rmMistakeBtn.getAttribute('data-remove-mistake'));
            return;
          }

          const vTabBtn = target.closest('[data-vocab-tab]');
          if (vTabBtn) {
            AppState.vocabTab = vTabBtn.getAttribute('data-vocab-tab');
            UIEngine.render();
            return;
          }

          const vFilterBtn = target.closest('[data-vocab-filter]');
          if (vFilterBtn) {
            AppState.vocabFilter = vFilterBtn.getAttribute('data-vocab-filter');
            UIEngine.render();
            return;
          }

          const vSheetBtn = target.closest('[data-vocab-toggle-sheet]');
          if (vSheetBtn) {
            const raw = vSheetBtn.getAttribute('data-vocab-toggle-sheet') || '';
            const sepIdx = raw.indexOf('||');
            if (sepIdx !== -1) {
              const sId = raw.slice(0, sepIdx);
              const phrase = raw.slice(sepIdx + 2);
              const meta = findSentenceMeta(sId);
              if (meta) VocabularyEngine.toggleSave(meta.sentence, phrase);
            }
            return;
          }

          const vMasterBtn = target.closest('[data-vocab-mastered]');
          if (vMasterBtn) {
            VocabularyEngine.toggleMastered(vMasterBtn.getAttribute('data-vocab-mastered'));
            return;
          }

          const vDelBtn = target.closest('[data-vocab-delete]');
          if (vDelBtn) {
            VocabularyEngine.remove(vDelBtn.getAttribute('data-vocab-delete'));
            return;
          }

          const fcSrcBtn = target.closest('[data-fc-source]');
          if (fcSrcBtn) {
            AppState.vocabTab = fcSrcBtn.getAttribute('data-fc-source');
            AppState.flashcardIndex = 0;
            AppState.flashcardFlipped = false;
            UIEngine.render();
            return;
          }

          if (target.closest('#flashcard-card') && !target.closest('button')) {
            AppState.flashcardFlipped = !AppState.flashcardFlipped;
            UIEngine.render();
            return;
          }

          const rebindBtn = target.closest('[data-rebind-shortcut]');
          if (rebindBtn) {
            ShortcutManager.listeningKeyFor = rebindBtn.getAttribute('data-rebind-shortcut');
            rebindBtn.textContent = 'Nhấn phím mới...';
            return;
          }

          const lightboxEl = target.closest('[data-lightbox-src]');
          if (lightboxEl) {
            UIEngine.openLightbox(lightboxEl.getAttribute('data-lightbox-src'));
            return;
          }

          const emptyActionBtn = target.closest('[data-empty-action]');
          if (emptyActionBtn) {
            const act = emptyActionBtn.getAttribute('data-empty-action');
            if (act === 'refresh-data') DataService.load(true).then(function () { UIEngine.render(); });
            else if (act === 'clear-course-search') { AppState.courseSearch = ''; UIEngine.render(); }
            else if (act === 'clear-lesson-filter') { AppState.courseFilter = 'all'; AppState.lessonSearch = ''; UIEngine.render(); }
            else if (act === 'switch-vocab-all') { AppState.vocabTab = 'all'; UIEngine.render(); }
            else if (act === 'go-courses') Router.navigate('courses');
            return;
          }

          // Direct ID actions
          const btnEl = target.closest('button');
          if (!btnEl) return;
          switch (btnEl.id) {
            case 'ws-back-btn':
              Router.navigate(AppState.session.courseId ? 'course-detail' : 'home');
              break;
            case 'ws-drawer-btn':
              UIEngine.openDrawer();
              break;
            case 'ws-pause-btn':
              TimerManager.togglePause();
              break;
            case 'ws-quick-settings-btn':
            case 'dock-speed-btn':
              UIEngine.openQuickSettings();
              break;
            case 'ws-shortcuts-btn':
              UIEngine.openShortcutsModal();
              break;
            case 'ws-focus-btn':
              AppState.focusMode = !AppState.focusMode;
              document.body.classList.toggle('focus-mode', AppState.focusMode);
              UIEngine.renderWorkspaceTopbarOnly();
              break;
            case 'stage-listen-pill':
            case 'ws-waveform':
            case 'dock-play-btn':
            case 'fb-speak-sentence':
              AudioEngine.speakSentence(false);
              break;
            case 'stage-slow-btn':
              AudioEngine.slowReplay();
              break;
            case 'stage-stop-audio-btn':
              AudioEngine.stop();
              break;
            case 'dock-toggle-trans':
              SettingsManager.updateSetting('showTranslation', !AppState.settings.showTranslation);
              break;
            case 'dock-hint-btn':
              HintEngine.applyNextHint();
              break;
            case 'dock-bookmark-btn': {
              const s = DictationEngine.getCurrentSentence();
              if (s) ReviewEngine.toggleBookmark(s.id);
              break;
            }
            case 'dock-note-btn': {
              const s = DictationEngine.getCurrentSentence();
              if (!s) break;
              AppState.ui.noteOpenFor = AppState.ui.noteOpenFor === s.id ? null : s.id;
              UIEngine.updateNoteBoxDOM();
              UIEngine.updateDockDOM();
              if (AppState.ui.noteOpenFor) {
                const ni = document.getElementById('sentence-note-input');
                if (ni) ni.focus();
              }
              break;
            }
            case 'note-close-btn':
              AppState.ui.noteOpenFor = null;
              UIEngine.updateNoteBoxDOM();
              UIEngine.updateDockDOM();
              break;
            case 'dock-autonext-btn':
              SettingsManager.updateSetting('autoNext', !AppState.settings.autoNext);
              break;
            case 'dock-reveal-btn':
            case 'fb-reveal-btn':
              DictationEngine.toggleRevealAnswer();
              break;
            case 'dock-retry-btn':
            case 'fb-retry-btn':
              DictationEngine.retryCurrentSentence();
              break;
            case 'dock-primary-btn':
              if (btnEl.getAttribute('data-primary-mode') === 'next') {
                DictationEngine.nextSentence();
              } else {
                DictationEngine.checkCurrentAnswer();
              }
              break;
            case 'dock-prev-btn':
              DictationEngine.prevSentence();
              break;
            case 'dock-next-btn':
              DictationEngine.nextSentence();
              break;
            case 'daily-goal-dec':
              SettingsManager.updateSetting('dailyGoal', Math.max(5, Number(AppState.settings.dailyGoal || 20) - 5));
              break;
            case 'daily-goal-inc':
              SettingsManager.updateSetting('dailyGoal', Math.min(200, Number(AppState.settings.dailyGoal || 20) + 5));
              break;
            case 'cp-start-btn': {
              const cfg = AppState.customPracticeConfig;
              let pool = UIEngine.getCustomPracticePool(cfg);
              if (pool.length === 0) break;
              if (cfg.shuffle) {
                pool = pool.slice();
                for (let i = pool.length - 1; i > 0; i--) {
                  const j = Math.floor(Math.random() * (i + 1));
                  const tmp = pool[i];
                  pool[i] = pool[j];
                  pool[j] = tmp;
                }
              }
              const picked = pool.slice(0, Math.max(5, Number(cfg.count || 15)));
              DictationEngine.startSession({
                mode: 'custom',
                title: 'Luyện tập tùy chỉnh',
                subtitle: 'Phiên tùy chỉnh · ' + picked.length + ' câu',
                sentences: picked
              });
              break;
            }
            case 'fc-prev-btn':
              AppState.flashcardIndex = Math.max(0, (AppState.flashcardIndex || 0) - 1);
              AppState.flashcardFlipped = false;
              UIEngine.render();
              break;
            case 'fc-next-btn':
              AppState.flashcardIndex = (AppState.flashcardIndex || 0) + 1;
              AppState.flashcardFlipped = false;
              UIEngine.render();
              break;
            case 'fc-shuffle-btn': {
              const myItems = VocabularyEngine.getAllItems();
              const sheetItems = VocabularyEngine.getAllSheetVocab();
              const useMy = (AppState.vocabTab || 'my') === 'my' && myItems.length > 0;
              const deckLen = (useMy ? myItems : sheetItems).length;
              if (deckLen > 1) {
                let nextIdx = AppState.flashcardIndex || 0;
                while (nextIdx === (AppState.flashcardIndex || 0)) {
                  nextIdx = Math.floor(Math.random() * deckLen);
                }
                AppState.flashcardIndex = nextIdx;
              }
              AppState.flashcardFlipped = false;
              UIEngine.render();
              break;
            }
            case 'res-review-wrong-btn': {
              const wrongs = AppState.session.sentences.filter(function (sent) {
                const c = AppState.session.checked[sent.id];
                return !c || c.revealed || c.firstAccuracy !== 100 || c.hintsUsed > 0;
              });
              DictationEngine.startSession({
                mode: 'mistakes',
                title: 'Ôn tập câu chưa đúng lần đầu',
                subtitle: AppState.session.title,
                sentences: wrongs
              });
              break;
            }
            case 'res-retry-lesson-btn':
              if (AppState.session.courseId && AppState.session.lessonId) {
                DictationEngine.startLesson(AppState.session.courseId, AppState.session.lessonId, false);
              } else {
                DictationEngine.startSession({
                  mode: AppState.session.mode,
                  title: AppState.session.title,
                  subtitle: AppState.session.subtitle,
                  sentences: AppState.session.sentences
                });
              }
              break;
            case 'vocab-practice-btn':
              VocabularyEngine.startVocabPractice(AppState.vocabTab === 'all');
              break;
            case 'vocab-export-csv':
              VocabularyEngine.exportCSV();
              break;
            case 'voice-preview-btn':
              AudioEngine.speak('This is a voice preview for Henglish Dictation.', { repeats: 1 });
              break;
            case 'reset-shortcuts-btn':
              AppState.settings.shortcuts = Object.assign({}, DEFAULT_SHORTCUTS);
              StorageService.saveSettings();
              showToast('Đã khôi phục phím tắt mặc định');
              UIEngine.render();
              break;
            case 'data-refresh-sheets':
              DataService.load(true).then(function () { UIEngine.render(); });
              break;
            case 'data-export-json': {
              const json = StorageService.exportAllJSON();
              const blob = new Blob([json], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'henglish_backup_' + todayISO() + '.json';
              a.click();
              URL.revokeObjectURL(url);
              showToast('Đã xuất dữ liệu JSON', 'File sao lưu đã được tải xuống.');
              break;
            }
            case 'data-reset-all':
              showConfirm(
                'Xóa toàn bộ lịch sử học tập?',
                'Hành động này sẽ xóa tiến độ, câu đã lưu, từ vựng và thống kê trên trình duyệt này. Bạn nên xuất file JSON trước khi xóa.',
                function () {
                  StorageService.resetAllData();
                  showToast('Đã xóa dữ liệu học tập');
                  UIEngine.render();
                },
                'Xóa dữ liệu'
              );
              break;
          }
        });

        // Delegated Change / Input Handlers
        document.addEventListener('change', function (e) {
          const t = e.target;
          if (t.id === 'difficulty-select') {
            DictationEngine.setDifficulty(t.value);
          } else if (t.id === 'lesson-sort-select') {
            AppState.courseSort = t.value;
            UIEngine.render();
          } else if (t.id === 'vocab-course-select') {
            AppState.vocabCourseFilter = t.value;
            UIEngine.render();
          } else if (t.id === 'cp-course-select') {
            AppState.customPracticeConfig.courseId = t.value;
            UIEngine.render();
          } else if (t.id === 'cp-source-select') {
            AppState.customPracticeConfig.source = t.value;
            UIEngine.render();
          } else if (t.id === 'cp-shuffle-toggle') {
            AppState.customPracticeConfig.shuffle = t.checked;
            UIEngine.render();
          } else if (t.id === 'import-mode-select') {
            AppState.ui.importMode = t.value;
          } else if (t.hasAttribute('data-setting-toggle')) {
            SettingsManager.updateSetting(t.getAttribute('data-setting-toggle'), t.checked);
          } else if (t.hasAttribute('data-setting-select')) {
            SettingsManager.updateSetting(t.getAttribute('data-setting-select'), t.value);
          } else if (t.hasAttribute('data-setting-number')) {
            SettingsManager.updateSetting(t.getAttribute('data-setting-number'), Number(t.value));
          } else if (t.id === 'data-import-json' && t.files && t.files[0]) {
            const reader = new FileReader();
            reader.onload = function (ev) {
              try {
                StorageService.importAllJSON(ev.target.result, AppState.ui.importMode || 'merge');
                SettingsManager.applyTheme();
                showToast('Đã khôi phục dữ liệu', 'Tiến độ học tập của bạn đã được nhập thành công.');
                UIEngine.render();
              } catch (err) {
                showToast('Lỗi nhập file JSON', err.message || 'Tệp không đúng định dạng.', 'error');
              }
            };
            reader.readAsText(t.files[0]);
            t.value = '';
          }
        });

        document.addEventListener('input', function (e) {
          const t = e.target;
          if (t.hasAttribute('data-setting-range')) {
            const key = t.getAttribute('data-setting-range');
            const val = Number(t.value);
            SettingsManager.updateSetting(key, val);
            if (key === 'rate') {
              const el = document.getElementById('rate-display');
              if (el) el.textContent = val.toFixed(2) + 'x';
            } else if (key === 'pitch') {
              const el = document.getElementById('pitch-display');
              if (el) el.textContent = val.toFixed(2);
            } else if (key === 'repeatDelayMs') {
              const el = document.getElementById('repeat-delay-display');
              if (el) el.textContent = val + 'ms';
            } else if (key === 'dailyGoal') {
              const el = document.getElementById('daily-goal-display');
              if (el) el.textContent = val + ' câu';
            }
          } else if (t.id === 'cp-count-range') {
            AppState.customPracticeConfig.count = Number(t.value);
            const lbl = document.getElementById('cp-count-label');
            if (lbl) lbl.textContent = t.value + ' câu';
          } else if (t.id === 'sentence-note-input') {
            const s = DictationEngine.getCurrentSentence();
            if (s) {
              AppState.notes[s.id] = t.value;
              StorageService.saveNotes();
            }
          } else if (t.id === 'courses-filter-input') {
            AppState.courseSearch = t.value;
            UIEngine.render();
            const el = document.getElementById('courses-filter-input');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
          } else if (t.id === 'lesson-search-input') {
            AppState.lessonSearch = t.value;
            UIEngine.render();
            const el = document.getElementById('lesson-search-input');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
          } else if (t.id === 'vocab-search-input') {
            AppState.vocabSearch = t.value;
            UIEngine.render();
            const el = document.getElementById('vocab-search-input');
            if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
          }
        });
      }

      /* =========================================
         16. APPLICATION INITIALIZATION
      ========================================= */
      /* Grouped practice adapter: keep existing sentence-level records and tools. */
      function groupIndices() {
        const current = DictationEngine.getCurrentSentence();
        if (!current) return [];
        const key = current.groupId || current.id;
        return AppState.session.sentences.reduce(function (out, item, index) {
          if ((item.groupId || item.id) === key) out.push(index);
          return out;
        }, []);
      }
      function groupAllCorrect() {
        return groupIndices().every(function (index) {
          const c = AppState.session.checked[AppState.session.sentences[index].id];
          return c && c.result && c.result.isPerfect && !c.revealed;
        });
      }
      function groupReady() {
        return groupIndices().every(function (index) {
          const c = AppState.session.checked[AppState.session.sentences[index].id];
          return c && (c.revealed || (c.result && c.result.isPerfect && c.typed === DictationEngine.buildFullSentenceFromSlots(AppState.session.sentences[index])));
        });
      }
      function scheduleSentenceAudio(delay) {
        const session = AppState.session;
        const index = session.sentenceIndex;
        const token = AppState.audio.playToken;
        setTimeout(function () {
          if (AppState.currentView !== 'dictation' || AppState.session !== session || session.sentenceIndex !== index || session.isPaused || !AppState.settings.autoPlay || token !== AppState.audio.playToken) return;
          if (groupIndices().length > 1) playGroup(true);
          else AudioEngine.speakSentence(true);
        }, delay);
      }
      function playGroup(auto) {
        if (AppState.session.isPaused) return;
        const items = groupIndices().map(function (index) { return AppState.session.sentences[index]; });
        if (!auto) {
          items.forEach(function (item) {
            const c = AppState.session.checked[item.id] || {};
            c.replayCount = (c.replayCount || 0) + 1;
            AppState.session.checked[item.id] = c;
            const p = AppState.progress[item.id];
            if (p) p.replayCount = (p.replayCount || 0) + 1;
          });
          StorageService.saveProgress();
          StorageService.scheduleSaveActiveSession();
        }
        AudioEngine.playItems(items, { repeats: auto ? Number(AppState.settings.autoPlayCount) : 1 });
      }
      const originalStage = UIEngine.renderDictationStageHTML;
      const originalDock = UIEngine.buildDockHTML;
      const originalCheck = DictationEngine.checkCurrentAnswer;
      const originalDifficulty = DictationEngine.setDifficulty;
      const originalDrawer = UIEngine.openDrawer;
      function groupCompactRow(sentence, index) {
        const diff = DictationEngine.getDifficulty();
        const checked = AppState.session.checked[sentence.id] || {};
        let inputs;
        if (DictationEngine.isFreeTypeMode(diff)) {
          inputs = '<textarea class="expert-textarea" data-group-free="' + index + '" rows="2" spellcheck="false" autocomplete="off" aria-label="Nhập câu ' + (index + 1) + '">' + escapeHtml(AppState.session.answers[sentence.id] || '') + '</textarea>';
        } else {
          const typed = DictationEngine.getTypedSlotsArray(sentence);
          let edit = 0;
          inputs = '<div class="word-canvas">' + DictationEngine.getWordSlots(sentence).map(function (slot) {
            if (!slot.editable) return '<span class="word-slot static-word">' + escapeHtml(slot.raw) + '</span>';
            const pos = edit++;
            const value = typed[pos] || '';
            const target = slot.clean || slot.raw;
            const level = HintEngine.getSlotRevealLevel(sentence.id, pos);
            const hint = diff === 'basic' || level ? target.slice(0, Math.max(1, Math.min(3, level))) : '';
            const norm = function (v) { return AnswerEngine.normalizeText(v, AppState.settings.strictMode, AppState.settings.ignoreCase); };
            const cls = checked.result || (AppState.settings.liveFeedback && value) ? (norm(value) === norm(target) ? ' correct' : ' wrong') : '';
            return '<span style="width:' + Math.min(220, Math.max(26, measureWordWidth(value, target) * .8)) + 'px;max-width:100%"><input class="group-slot' + cls + '" data-group-slot="' + index + '" data-slot="' + pos + '" value="' + escapeHtml(value) + '" placeholder="' + escapeHtml(hint) + '" aria-label="Từ ' + (pos + 1) + '" autocomplete="off" autocapitalize="off" spellcheck="false"></span>';
          }).join('') + '</div>';
        }
        const feedback = UIEngine.buildFeedbackHTML(sentence).replace(/id="(fb-[^"]+)"/g, 'data-group-fb="$1"');
        return inputs + (AppState.settings.showTranslation && diff !== 'blind' && sentence.vietnamese ? '<div class="translation-box">' + escapeHtml(sentence.vietnamese) + '</div>' : '') + feedback;
      }
      UIEngine.buildDockHTML = function (sentence) {
        let html = originalDock.call(this, sentence);
        const indices = groupIndices();
        if (indices.length < 2) return html;
        const ready = groupReady();
        html = html.replace(/data-primary-mode="(?:next|check)"/, 'data-primary-mode="' + (ready ? 'next' : 'check') + '"');
        html = html.replace(/<span>(?:Hoàn thành|Tiếp tục|Kiểm tra)<\/span>/, '<span>' + (ready ? (indices[indices.length - 1] === AppState.session.sentences.length - 1 ? 'Hoàn thành' : 'Nhóm tiếp theo') : 'Kiểm tra tất cả') + '</span>');
        if (indices[0] === 0) html = html.replace('id="dock-prev-btn"', 'disabled id="dock-prev-btn"');
        return html;
      };
      UIEngine.renderDictationStageHTML = function () {
        const html = originalStage.call(this);
        const indices = groupIndices();
        if (indices.length < 2) return html;
        const centerStart = html.indexOf('<div class="stage-center"');
        const dockStart = html.indexOf('<div id="stage-dock-holder">');
        if (centerStart < 0 || dockStart < 0) return html;
        const active = AppState.session.sentenceIndex;
        const activeCenter = html.slice(centerStart, dockStart).replace(/<div class="sentence-image-box"[\s\S]*?<\/div>/, '');
        const items = indices.map(function (index) { return AppState.session.sentences[index]; });
        const img = DictationEngine.getDifficulty() === 'blind' ? '' : normalizeImageUrl(items.find(function (x) { return x.groupImage; })?.groupImage || items.find(function (x) { return x.image; })?.image || '');
        const shared = img ? '<div class="sentence-image-box group-shared-image" id="sentence-image-box" data-lightbox-src="' + escapeHtml(img) + '"><img src="' + escapeHtml(img) + '" alt="Hình minh họa nhóm" referrerpolicy="no-referrer"></div>' : '';
        const rows = indices.map(function (index, offset) {
          const item = AppState.session.sentences[index];
          const c = AppState.session.checked[item.id] || {};
          const label = offset < 26 ? String.fromCharCode(65 + offset) : String(offset + 1);
          return '<section class="group-row ' + (index === active ? 'current' : '') + '" data-group-row="' + index + '"><div class="group-row-head"><span class="group-row-label">' + label + '. ' + (index === active ? 'Đang chọn' : '') + '</span><span class="audio-meta-chip">' + (item.audio ? 'Original audio' : 'System voice') + '</span>' + (typeof c.accuracy === 'number' ? '<span class="audio-meta-chip">' + c.accuracy + '%</span>' : '') + '<button class="btn btn-soft btn-sm" data-group-play="' + index + '">' + renderSvgIcon('volume-2') + 'Nghe</button><button class="btn btn-outline btn-sm" data-group-select="' + index + '">' + (index === active ? 'Đang chọn' : 'Chọn câu') + '</button></div>' + (index === active ? activeCenter : groupCompactRow(item, index)) + '</section>';
        }).join('');
        return html.slice(0, centerStart) + '<div class="group-sheet"><div class="group-heading"><span class="label-caps">Nhóm ' + escapeHtml(items[0].sheetId || '') + ' · ' + items.length + ' câu</span><button class="btn btn-primary btn-sm" id="group-play-all">' + renderSvgIcon('play') + 'Phát tất cả</button></div>' + shared + rows + '</div>' + html.slice(dockStart);
      };
      function checkGroup() {
        const indices = groupIndices();
        if (indices.length < 2) { originalCheck.call(DictationEngine); return; }
        const active = AppState.session.sentenceIndex;
        clearTimeout(AppState.ui.autoNextTimer);
        AppState.ui.batchChecking = true;
        try {
          indices.forEach(function (index) {
            const item = AppState.session.sentences[index];
            const c = AppState.session.checked[item.id];
            if (c && (c.revealed || (c.result && c.result.isPerfect && c.typed === DictationEngine.buildFullSentenceFromSlots(item)))) return;
            AppState.session.sentenceIndex = index;
            originalCheck.call(DictationEngine);
          });
        } finally {
          AppState.session.sentenceIndex = active;
          AppState.ui.batchChecking = false;
        }
        StorageService.flushSaveActiveSession();
        UIEngine.renderDictationStageOnly();
        UIEngine.updateSidebarBadges();
        if (groupAllCorrect() && AppState.settings.autoNext && !AppState.session.isPaused) {
          AppState.ui.autoNextTimer = setTimeout(function () { DictationEngine.nextSentence(); }, AppState.settings.autoNextDelay || 2000);
        }
      }
      DictationEngine.checkCurrentAnswer = checkGroup;
      DictationEngine.setDifficulty = function (next) {
        if (next === this.getDifficulty()) return;
        const prev = this.getDifficulty();
        const active = this.getCurrentSentence();
        const answers = AppState.session.answers;
        const byMode = AppState.session.rawAnswersByMode;
        AppState.session.sentences.forEach(function (sentence) {
          if (active && sentence.id === active.id) return;
          const modes = byMode[sentence.id] || (byMode[sentence.id] = {});
          modes[prev] = answers[sentence.id] || '';
          answers[sentence.id] = typeof modes[next] === 'string' ? modes[next] : '';
        });
        originalDifficulty.call(this, next);
      };
      UIEngine.openDrawer = function () {
        originalDrawer.call(this);
        const grid = document.getElementById('drawer-grid');
        const seen = new Set();
        let n = 0;
        grid.innerHTML = AppState.session.sentences.map(function (item, index) {
          const key = item.groupId || item.id;
          if (seen.has(key)) return '';
          seen.add(key); n++;
          const items = AppState.session.sentences.filter(function (x) { return (x.groupId || x.id) === key; });
          const records = items.map(function (x) { return AppState.session.checked[x.id]; });
          const cls = groupIndices().includes(index) ? 'current' : records.every(function (c) { return c && c.result && c.result.isPerfect; }) ? 'correct' : records.some(function (c) { return c && c.result; }) ? 'wrong' : '';
          return '<button class="num-cell ' + cls + '" data-jump-sentence="' + index + '" title="' + items.length + ' câu">' + n + '</button>';
        }).join('');
      };
      function selectGroupRow(index, render) {
        if (!groupIndices().includes(index)) return false;
        if (index !== AppState.session.sentenceIndex) {
          AudioEngine.stop();
          clearTimeout(AppState.ui.autoNextTimer);
          AppState.session.sentenceIndex = index;
          AppState.ui.activeSlotIndex = 0;
          StorageService.flushSaveActiveSession();
          if (render) UIEngine.renderDictationStageOnly();
        }
        return true;
      }
      document.addEventListener('input', function (event) {
        const el = event.target;
        if (el.matches('#smart-master-input,#expert-dictation-input')) clearTimeout(AppState.ui.autoNextTimer);
        if (!el.matches('[data-group-slot],[data-group-free]')) return;
        clearTimeout(AppState.ui.autoNextTimer);
        const index = Number(el.getAttribute('data-group-slot') ?? el.getAttribute('data-group-free'));
        const sentence = AppState.session.sentences[index];
        if (!sentence) return;
        if (el.hasAttribute('data-group-free')) {
          AppState.session.answers[sentence.id] = el.value;
          const modes = AppState.session.rawAnswersByMode[sentence.id] || (AppState.session.rawAnswersByMode[sentence.id] = {});
          modes[DictationEngine.getDifficulty()] = el.value;
        } else {
          const pos = Number(el.dataset.slot);
          const arr = DictationEngine.getTypedSlotsArray(sentence);
          arr[pos] = el.value;
          DictationEngine.setTypedSlotsArray(sentence, arr);
          el.classList.remove('correct', 'wrong');
          if (AppState.settings.liveFeedback && el.value) {
            const slot = DictationEngine.getEditableSlots(sentence)[pos];
            const norm = function (v) { return AnswerEngine.normalizeText(v, AppState.settings.strictMode, AppState.settings.ignoreCase); };
            el.classList.add(norm(el.value) === norm(slot.clean || slot.raw) ? 'correct' : 'wrong');
          }
        }
        const c = AppState.session.checked[sentence.id];
        if (c && c.result) { delete c.result; delete c.accuracy; }
        const row = el.closest('.group-row');
        if (row) row.querySelectorAll('.feedback-panel').forEach(function (x) { x.remove(); });
        UIEngine.updateDockDOM();
        StorageService.scheduleSaveActiveSession();
      });
      document.addEventListener('paste', function (event) {
        if (event.target.matches('[data-group-slot],[data-group-free]') && !AppState.settings.allowPaste) event.preventDefault();
      }, true);
      document.addEventListener('keydown', function (event) {
        const el = event.target;
        if (!el.matches('[data-group-slot],[data-group-free]') || event.isComposing) return;
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); checkGroup(); }
        if (event.key === ' ' && el.hasAttribute('data-group-slot')) {
          const all = Array.from(el.closest('.group-row').querySelectorAll('[data-group-slot]'));
          const next = all[all.indexOf(el) + 1];
          if (next) { event.preventDefault(); next.focus(); }
        }
      });
      document.addEventListener('click', function (event) {
        const target = event.target;
        const playAll = target.closest('#group-play-all');
        if (playAll) { event.stopImmediatePropagation(); playGroup(false); return; }
        const button = target.closest('[data-group-play],[data-group-select],[data-group-fb]');
        if (button) {
          event.stopImmediatePropagation();
          const index = Number(button.dataset.groupPlay ?? button.dataset.groupSelect ?? button.closest('[data-group-row]').dataset.groupRow);
          if (!selectGroupRow(index, true)) return;
          if (button.hasAttribute('data-group-play') || button.dataset.groupFb === 'fb-speak-sentence') AudioEngine.speakSentence(false);
          else if (button.dataset.groupFb === 'fb-retry-btn') DictationEngine.retryCurrentSentence();
          else if (button.dataset.groupFb === 'fb-reveal-btn') DictationEngine.toggleRevealAnswer();
          return;
        }
        const save = target.closest('[data-save-vocab]');
        const row = target.closest('[data-group-row]');
        if (save && row) {
          event.stopImmediatePropagation();
          const item = AppState.session.sentences[Number(row.dataset.groupRow)];
          if (item) VocabularyEngine.toggleSave(item, save.dataset.saveVocab);
          UIEngine.renderDictationStageOnly();
        }
        const whole = target.closest('[data-play-sentence-id]');
        if (whole) {
          event.stopImmediatePropagation();
          const meta = findSentenceMeta(whole.dataset.playSentenceId);
          if (meta) AudioEngine.playItems([meta.sentence], { repeats: 1 });
          else { const item = Object.values(AppState.vocabulary).find(function (v) { return v.sentenceId === whole.dataset.playSentenceId; }); if (item) AudioEngine.speak(item.english, { repeats: 1 }); }
        }
      }, true);

      function init() {
        StorageService.loadAll();
        SettingsManager.applyTheme();
        AudioEngine.init();
        ShortcutManager.init();
        bindGlobalEvents();

        DataService.load(false).then(function () {
          UIEngine.render();
        });
        window.addEventListener('load', refreshIcons);
      }

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
      } else {
        init();
      }
    })();
  