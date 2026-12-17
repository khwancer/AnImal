import { normalizeMedia } from './domain.js';

export const BOOK_ROWS = [
  'KAAWWWWCCWWWWAAK',
  'KHHAAAAPPAAAAHHK',
  'KAAAAAAPPAAAAAAK',
  '.KKKKAAPPAAKKKK.',
  '....KKKKKKKK....'
];

export const SCREEN_ROWS = [
  '..KKKKKKKKKKKK..',
  'KHHAAQQWWQQAAHHK',
  'KHHAAQQWWWQAAHHK',
  '.KKAAQQWWQQAAKK.',
  '..KKKKKKKKKKKK..'
];

export const MASCOT_LIST = [
  {
    id: 'capibara',
    name: 'Capibara',
    hasMikanOption: true,
    colors: {
      K: '#26140a',
      S: '#7c4726',
      D: '#3a200f',
      M: '#b87645',
      L: '#d99b66',
      O: '#fb923c',
      G: '#4ade80',
      H: '#7c4726'
    },
    headRows: [
      '.......GG.......',
      '......OOOO......',
      '..KK..OOOO..KK..',
      '.KMMKLLLLLLKMMK.',
      '.KMMLLLLLLLLMMK.',
      '.KMLKKLLLLKKLMK.',
      '.KMLLLSSSSLLLMK.',
      '.KMLLSSSSSSLLMK.',
      '.KMLLSDSSDSLLMK.',
      '.KMMMSSSSSSMMMK.',
      '.KMMMSSSSSSMMMK.'
    ],
    themes: {
      dark: {
        bg: '#18120e',
        surface: '#231a14',
        surface2: '#2f231b',
        border: '#433227',
        text: '#f7efe8',
        muted: '#baa493',
        accent: '#f97316',
        accentHover: '#fb923c',
        accentInk: '#18120e',
        accentText: '#fb923c',
        accentSoft: 'rgba(249, 115, 22, 0.16)',
        accentGlow: 'rgba(249, 115, 22, 0.28)',
        statusUnread: '#4ade80',
        statusCaughtUp: '#ef4444',
        iconBg: '#1c140f'
      },
      light: {
        bg: '#faf4ed',
        surface: '#ffffff',
        surface2: '#f2e7da',
        border: '#dfd0be',
        text: '#2c1b10',
        muted: '#785944',
        accent: '#b8460b',
        accentHover: '#9a3808',
        accentInk: '#ffffff',
        accentText: '#a63e0a',
        accentSoft: 'rgba(184, 70, 11, 0.12)',
        accentGlow: 'rgba(184, 70, 11, 0.22)',
        statusUnread: '#16a34a',
        statusCaughtUp: '#dc2626',
        iconBg: '#2a1c13'
      }
    }
  },
  {
    id: 'cat',
    name: 'Gato',
    colors: {
      K: '#121118',
      F: '#38374c',
      L: '#52516e',
      I: '#f472b6',
      E: '#facc15',
      M: '#f8fafc',
      S: '#cbd5e1',
      H: '#f1f5f9'
    },
    headRows: [
      '................',
      '..KK........KK..',
      '.KFIK......KIFK.',
      '.KFFKKKKKKKKFFK.',
      '.KFFLLLLLLLLFFK.',
      '.KFLEEKLLKEELFK.',
      '.KFLEEKLLKEELFK.',
      '.KFFLLLLLLLLFFK.',
      '.KFFLLMIIMLLFFK.',
      '.KFFMMMMMMMMFFK.',
      '.KFFSSSSSSSSFFK.'
    ],
    themes: {
      dark: {
        bg: '#11121c',
        surface: '#191b2b',
        surface2: '#24273d',
        border: '#343857',
        text: '#eef0fa',
        muted: '#9aa0bd',
        accent: '#f472b6',
        accentHover: '#f9a8d4',
        accentInk: '#180c14',
        accentText: '#f9a8d4',
        accentSoft: 'rgba(244, 114, 182, 0.16)',
        accentGlow: 'rgba(244, 114, 182, 0.28)',
        statusUnread: '#34d399',
        statusCaughtUp: '#fb7185',
        iconBg: '#141624'
      },
      light: {
        bg: '#f4f5fb',
        surface: '#ffffff',
        surface2: '#e8eaf6',
        border: '#d3d7eb',
        text: '#181926',
        muted: '#5c607d',
        accent: '#be185d',
        accentHover: '#9d174d',
        accentInk: '#ffffff',
        accentText: '#b31657',
        accentSoft: 'rgba(190, 24, 93, 0.12)',
        accentGlow: 'rgba(190, 24, 93, 0.22)',
        statusUnread: '#059669',
        statusCaughtUp: '#e11d48',
        iconBg: '#1e2033'
      }
    }
  },
  {
    id: 'red-panda',
    name: 'Panda Rojo',
    colors: {
      K: '#24120b',
      R: '#d9481f',
      D: '#9a2e13',
      U: '#fff7ed',
      T: '#fed7aa',
      N: '#431407',
      H: '#3b1d12'
    },
    headRows: [
      '................',
      '.KKKK......KKKK.',
      'KUUUUKKKKKKUUUUK',
      'KUDUURRRRRRUUDUK',
      '.KRRUURRRRUURRK.',
      '.KRRRRRRRRRRRRK.',
      '.KRUUKKRRKKUURK.',
      '.KUUUDRUURDUUUK.',
      '.KUUUUUNNUUUUUK.',
      '.KRRUUUUUUUURRK.',
      '.KRRTTTTTTTTRRK.'
    ],
    themes: {
      dark: {
        bg: '#19100e',
        surface: '#251714',
        surface2: '#33201c',
        border: '#4a2f29',
        text: '#fff5ee',
        muted: '#bfa097',
        accent: '#f06438',
        accentHover: '#f8835b',
        accentInk: '#1b0d09',
        accentText: '#f8835b',
        accentSoft: 'rgba(240, 100, 56, 0.16)',
        accentGlow: 'rgba(240, 100, 56, 0.28)',
        statusUnread: '#22c55e',
        statusCaughtUp: '#fb7185',
        iconBg: '#1f1310'
      },
      light: {
        bg: '#fdf6f0',
        surface: '#ffffff',
        surface2: '#f6e8dc',
        border: '#e5cfc0',
        text: '#2b140d',
        muted: '#7a4c3e',
        accent: '#b83512',
        accentHover: '#992b0e',
        accentInk: '#ffffff',
        accentText: '#ad3211',
        accentSoft: 'rgba(184, 53, 18, 0.12)',
        accentGlow: 'rgba(184, 53, 18, 0.22)',
        statusUnread: '#16a34a',
        statusCaughtUp: '#e11d48',
        iconBg: '#2b1814'
      }
    }
  },
  {
    id: 'lizard',
    name: 'Lagarto',
    colors: {
      K: '#0f2918',
      G: '#4ade80',
      L: '#86efac',
      D: '#16a34a',
      M: '#15803d',
      E: '#fef08a',
      H: '#22c55e'
    },
    headRows: [
      '......KKKK......',
      '....KKDDDDKK....',
      '..KKGGGGGGGGKK..',
      '.KGGGLLLLLLGGGK.',
      '.KKEKLLLLLLKEKK.',
      '.KEKKLLLLLLKKEK.',
      '.KGGGLLLLLLGGGK.',
      '.KGGGGMLLMGGGGK.',
      '.KGGGGLLLLGGGGK.',
      '.KGGMMMMMMMMGGK.',
      '.KDDDDGGGGDDDDK.'
    ],
    themes: {
      dark: {
        bg: '#0b1711',
        surface: '#12241b',
        surface2: '#1a3327',
        border: '#274a39',
        text: '#ecfdf3',
        muted: '#8cb59e',
        accent: '#22c55e',
        accentHover: '#4ade80',
        accentInk: '#07170e',
        accentText: '#4ade80',
        accentSoft: 'rgba(34, 197, 94, 0.16)',
        accentGlow: 'rgba(34, 197, 94, 0.28)',
        statusUnread: '#4ade80',
        statusCaughtUp: '#f87171',
        iconBg: '#0e1d15'
      },
      light: {
        bg: '#f0faf4',
        surface: '#ffffff',
        surface2: '#dff3e7',
        border: '#c4e5d1',
        text: '#0f291a',
        muted: '#466e57',
        accent: '#147a3b',
        accentHover: '#106330',
        accentInk: '#ffffff',
        accentText: '#126e35',
        accentSoft: 'rgba(20, 122, 59, 0.12)',
        accentGlow: 'rgba(20, 122, 59, 0.22)',
        statusUnread: '#15803d',
        statusCaughtUp: '#dc2626',
        iconBg: '#14291e'
      }
    }
  },
  {
    id: 'cow',
    name: 'Vaca',
    colors: {
      K: '#18181b',
      S: '#27272a',
      U: '#f8fafc',
      Y: '#fde68a',
      I: '#fda4af',
      B: '#f472b6',
      N: '#be123c',
      H: '#27272a'
    },
    headRows: [
      '...KK......KK...',
      '..KYYKKKKKKYYK..',
      'KKKSSUUUUUUUUKKK',
      'KIUSSSUUUUUUUUIK',
      '.KSSUUUUUUUUUUK.',
      '.KSSKKUUUUKKUUK.',
      '.KUUUUUUUUUUUUK.',
      '.KUUIIIIIIIIUUK.',
      '.KUIIINIIINIIUK.',
      '.KUUIIIIIIIIUUK.',
      '.KSSBBBBBBBBSSK.'
    ],
    themes: {
      dark: {
        bg: '#121215',
        surface: '#1b1b20',
        surface2: '#26262e',
        border: '#383844',
        text: '#fafafa',
        muted: '#a1a1aa',
        accent: '#fb7185',
        accentHover: '#fda4af',
        accentInk: '#1a0a0e',
        accentText: '#fda4af',
        accentSoft: 'rgba(251, 113, 133, 0.16)',
        accentGlow: 'rgba(251, 113, 133, 0.28)',
        statusUnread: '#34d399',
        statusCaughtUp: '#ef4444',
        iconBg: '#18181d'
      },
      light: {
        bg: '#f8f8fa',
        surface: '#ffffff',
        surface2: '#ededf2',
        border: '#d8d8e2',
        text: '#18181b',
        muted: '#52525b',
        accent: '#c8143c',
        accentHover: '#a61032',
        accentInk: '#ffffff',
        accentText: '#bc1238',
        accentSoft: 'rgba(200, 20, 60, 0.12)',
        accentGlow: 'rgba(200, 20, 60, 0.22)',
        statusUnread: '#16a34a',
        statusCaughtUp: '#dc2626',
        iconBg: '#272730'
      }
    }
  },
  {
    id: 'pig',
    name: 'Cerdo',
    colors: {
      K: '#3b0d1e',
      F: '#f9a8d4',
      L: '#fce7f3',
      S: '#f472b6',
      D: '#ec4899',
      N: '#831843',
      H: '#f472b6'
    },
    headRows: [
      '..KKKK....KKKK..',
      '.KSSFFKKKKFFSSK.',
      '.KSSFFFFFFFFSSK.',
      '.KFFLLLLLLLLFFK.',
      '.KFFLLLLLLLLFFK.',
      '.KFLKKLLLLKKLFK.',
      '.KFFFFSSSSFFFFK.',
      '.KFFFSNSSNSFFFK.',
      '.KFFFSNSSNSFFFK.',
      '.KFFFFSSSSFFFFK.',
      '.KFFDDDDDDDDFFK.'
    ],
    themes: {
      dark: {
        bg: '#1b1118',
        surface: '#271823',
        surface2: '#362130',
        border: '#4d3044',
        text: '#fdf2f8',
        muted: '#c49ab3',
        accent: '#f472b6',
        accentHover: '#f9a8d4',
        accentInk: '#1d0a15',
        accentText: '#f9a8d4',
        accentSoft: 'rgba(244, 114, 182, 0.16)',
        accentGlow: 'rgba(244, 114, 182, 0.28)',
        statusUnread: '#4ade80',
        statusCaughtUp: '#fb7185',
        iconBg: '#21141d'
      },
      light: {
        bg: '#fdf2f7',
        surface: '#ffffff',
        surface2: '#f9e2ee',
        border: '#ebc7da',
        text: '#3b0d1e',
        muted: '#7d435b',
        accent: '#be185d',
        accentHover: '#9d174d',
        accentInk: '#ffffff',
        accentText: '#b31657',
        accentSoft: 'rgba(190, 24, 93, 0.12)',
        accentGlow: 'rgba(190, 24, 93, 0.22)',
        statusUnread: '#16a34a',
        statusCaughtUp: '#e11d48',
        iconBg: '#331b2b'
      }
    }
  },
  {
    id: 'chick',
    name: 'Pollito',
    colors: {
      K: '#3b2106',
      Y: '#facc15',
      L: '#fef08a',
      G: '#eab308',
      R: '#fb7185',
      O: '#f97316',
      D: '#ea580c',
      H: '#eab308'
    },
    headRows: [
      '......KKKK......',
      '.....KKYYKK.....',
      '..KKKYYYYYYKKK..',
      '.KYYYLLLLLLYYYK.',
      '.KYYLLLLLLLLYYK.',
      '.KYLKKLLLLKKLYK.',
      '.KYLKKLLLLKKLYK.',
      '.KYRYYOOOOYYRYK.',
      '.KYYYYDDDDYYYYK.',
      '.KYYYYYYYYYYYYK.',
      '.KGGGGGGGGGGGGK.'
    ],
    themes: {
      dark: {
        bg: '#19150d',
        surface: '#241f13',
        surface2: '#332b1b',
        border: '#4a3f28',
        text: '#fefce8',
        muted: '#bfb38a',
        accent: '#eab308',
        accentHover: '#facc15',
        accentInk: '#1c1504',
        accentText: '#facc15',
        accentSoft: 'rgba(234, 179, 8, 0.16)',
        accentGlow: 'rgba(234, 179, 8, 0.28)',
        statusUnread: '#4ade80',
        statusCaughtUp: '#ef4444',
        iconBg: '#201a10'
      },
      light: {
        bg: '#fefbe8',
        surface: '#ffffff',
        surface2: '#f9f1c8',
        border: '#e6d99c',
        text: '#332107',
        muted: '#785c2a',
        accent: '#965003',
        accentHover: '#7a4002',
        accentInk: '#ffffff',
        accentText: '#8c4a03',
        accentSoft: 'rgba(150, 80, 3, 0.12)',
        accentGlow: 'rgba(150, 80, 3, 0.22)',
        statusUnread: '#16a34a',
        statusCaughtUp: '#dc2626',
        iconBg: '#2c2110'
      }
    }
  },
  {
    id: 'goat',
    name: 'Cabra',
    colors: {
      K: '#1c1917',
      B: '#92400e',
      U: '#f5f5f4',
      G: '#d6d3d1',
      T: '#a8a29e',
      E: '#fde047',
      N: '#57534e',
      H: '#44403c'
    },
    headRows: [
      '..KKK......KKK..',
      '.KBBK......KBBK.',
      '..KBBKKKKKKBBK..',
      'KKKGGUUUUUUGGKKK',
      'KGGUUUUUUUUUUGGK',
      '.KUUUUUUUUUUUUK.',
      '.KUEKKUUUUKKEUK.',
      '.KUUUUUGGUUUUUK.',
      '.KUUUUUNNUUUUUK.',
      '.KGGUUTTTTUUGGK.',
      '.KGGGGTTTTGGGGK.'
    ],
    themes: {
      dark: {
        bg: '#151413',
        surface: '#201e1c',
        surface2: '#2c2926',
        border: '#403b37',
        text: '#f5f5f4',
        muted: '#a8a29e',
        accent: '#ea8c1a',
        accentHover: '#f5a642',
        accentInk: '#191004',
        accentText: '#f5a642',
        accentSoft: 'rgba(234, 140, 26, 0.16)',
        accentGlow: 'rgba(234, 140, 26, 0.28)',
        statusUnread: '#34d399',
        statusCaughtUp: '#ef4444',
        iconBg: '#1c1a18'
      },
      light: {
        bg: '#f5f4f0',
        surface: '#ffffff',
        surface2: '#e7e5df',
        border: '#d3cfc6',
        text: '#1c1917',
        muted: '#57534e',
        accent: '#8f3f0c',
        accentHover: '#743209',
        accentInk: '#ffffff',
        accentText: '#85390b',
        accentSoft: 'rgba(143, 63, 12, 0.12)',
        accentGlow: 'rgba(143, 63, 12, 0.22)',
        statusUnread: '#15803d',
        statusCaughtUp: '#dc2626',
        iconBg: '#292524'
      }
    }
  },
  {
    id: 'baby-seal',
    name: 'Baby Seal',
    colors: {
      K: '#0f172a',
      U: '#ffffff',
      S: '#cbd5e1',
      D: '#94a3b8',
      I: '#bae6fd',
      R: '#fda4af',
      N: '#1e293b',
      H: '#e2e8f0'
    },
    headRows: [
      '....KKKKKKKK....',
      '..KKUUUUUUUUKK..',
      '.KSUUUUUUUUUUSK.',
      '.KUUUUUUUUUUUUK.',
      '.KSUIKUUUUIKUSK.',
      '.KSUKKUUUUKKUSK.',
      '.KSURUUNNUURUSK.',
      '.KSUSSSUUSSSUSK.',
      '.KSUSSDSSDSSUSK.',
      '.KSUUUUUUUUUUSK.',
      '.KSSSSSSSSSSSSK.'
    ],
    themes: {
      dark: {
        bg: '#0c1520',
        surface: '#132030',
        surface2: '#1b2d42',
        border: '#284260',
        text: '#f0f7ff',
        muted: '#8faac7',
        accent: '#38bdf8',
        accentHover: '#7dd3fc',
        accentInk: '#071421',
        accentText: '#7dd3fc',
        accentSoft: 'rgba(56, 189, 248, 0.16)',
        accentGlow: 'rgba(56, 189, 248, 0.28)',
        statusUnread: '#2dd4bf',
        statusCaughtUp: '#fb7185',
        iconBg: '#101c2b'
      },
      light: {
        bg: '#f0f7fc',
        surface: '#ffffff',
        surface2: '#e0eef8',
        border: '#c5dced',
        text: '#0f172a',
        muted: '#475569',
        accent: '#0369a1',
        accentHover: '#075985',
        accentInk: '#ffffff',
        accentText: '#036499',
        accentSoft: 'rgba(3, 105, 161, 0.12)',
        accentGlow: 'rgba(3, 105, 161, 0.22)',
        statusUnread: '#0d9488',
        statusCaughtUp: '#e11d48',
        iconBg: '#17304a'
      }
    }
  }
];

export function getMascot(id) {
  return MASCOT_LIST.find((m) => m.id === id) || MASCOT_LIST[0];
}

export function hexToRgb(hex) {
  const clean = String(hex || '#8b5cf6').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 139, g: 92, b: 246 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function mixHex(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clamp(a.r * (1 - t) + b.r * t);
  const g = clamp(a.g * (1 - t) + b.g * t);
  const bl = clamp(a.b * (1 - t) + b.b * t);
  return `#${((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1)}`;
}

function srgbChannel(v) {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * srgbChannel(r) + 0.7152 * srgbChannel(g) + 0.0722 * srgbChannel(b);
}

export function getContrastRatio(hexA, hexB) {
  const la = getRelativeLuminance(hexA);
  const lb = getRelativeLuminance(hexB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function getContrastText(hex) {
  const darkInk = '#14110b';
  const lightInk = '#ffffff';
  return getContrastRatio(hex, darkInk) >= getContrastRatio(hex, lightInk) ? darkInk : lightInk;
}

export function getMediaTheme(settings, mediaArg) {
  const s = settings || {};
  const media = normalizeMedia(mediaArg || s.activeMedia || 'manga');
  const scoped = s.mediaThemes && typeof s.mediaThemes === 'object' ? s.mediaThemes[media] : null;
  const mascot =
    (typeof scoped?.mascot === 'string' && scoped.mascot) ||
    (typeof s.mascot === 'string' && s.mascot) ||
    'capibara';
  const colorScheme =
    scoped?.colorScheme === 'light' || scoped?.colorScheme === 'dark'
      ? scoped.colorScheme
      : s.colorScheme === 'light'
        ? 'light'
        : 'dark';
  const capibaraMikan =
    typeof scoped?.capibaraMikan === 'boolean'
      ? scoped.capibaraMikan
      : typeof s.capibaraMikan === 'boolean'
        ? s.capibaraMikan
        : true;
  return { mascot, colorScheme, capibaraMikan };
}

export function areMediaThemesEqual(themeA, themeB) {
  if (!themeA || !themeB) return false;
  if (themeA.mascot !== themeB.mascot) return false;
  if (themeA.colorScheme !== themeB.colorScheme) return false;
  if (themeA.mascot === 'capibara' && Boolean(themeA.capibaraMikan) !== Boolean(themeB.capibaraMikan)) {
    return false;
  }
  return true;
}

export function resolveMascotScheme(settings, mediaArg) {
  return getMediaTheme(settings, mediaArg).colorScheme;
}

export function resolveMascotTheme(settings, mediaArg) {
  const mt = getMediaTheme(settings, mediaArg);
  const mascot = getMascot(mt.mascot);
  return mascot.themes[mt.colorScheme] || mascot.themes.dark;
}

export function resolveAccentHex(settings, overrideAccentHex, mediaArg) {
  if (overrideAccentHex) return overrideAccentHex;
  const theme = resolveMascotTheme(settings, mediaArg);
  return theme.accent || '#f97316';
}

function unpackRenderOptions(overrideAccentHexOrOpts, mediaArg) {
  if (overrideAccentHexOrOpts && typeof overrideAccentHexOrOpts === 'object') {
    return {
      overrideAccentHex: overrideAccentHexOrOpts.overrideAccentHex,
      media: overrideAccentHexOrOpts.media ?? mediaArg
    };
  }
  return {
    overrideAccentHex: overrideAccentHexOrOpts,
    media: mediaArg
  };
}

export function resolveMascotRenderColors(settings, overrideAccentHexOrOpts, mediaArg) {
  const s = settings || {};
  const { overrideAccentHex, media: explicitMedia } = unpackRenderOptions(
    overrideAccentHexOrOpts,
    mediaArg
  );
  const media = normalizeMedia(explicitMedia || s.activeMedia || 'manga');
  const mt = getMediaTheme(s, media);
  const mascot = getMascot(mt.mascot);
  const scheme = mt.colorScheme;
  const themeObj = mascot.themes[scheme] || mascot.themes.dark;
  const accentColor = resolveAccentHex(s, overrideAccentHex || s._resolvedAccent, media);

  const lum = getRelativeLuminance(accentColor);
  const coverColor = lum > 0.82 ? '#e11d48' : accentColor;

  const paletteColors = { ...mascot.colors };
  if (mascot.hasMikanOption && mt.capibaraMikan === false) {
    paletteColors.O = null;
    paletteColors.G = null;
  }

  const propRows = media === 'anime' ? SCREEN_ROWS : BOOK_ROWS;

  return {
    mascot,
    media,
    scheme,
    themeObj,
    iconBg: themeObj.iconBg,
    coverColor,
    colorMap: {
      ...paletteColors,
      W: '#f8fafc',
      C: '#cbd5e1',
      Q: '#0d1017',
      A: coverColor,
      P: mixHex(coverColor, '#000000', 0.22)
    },
    rows: mascot.headRows.concat(propRows)
  };
}

export function renderMascotSvg(settings, size = 32, overrideAccentHex, media) {
  const { iconBg, colorMap, rows } = resolveMascotRenderColors(settings, overrideAccentHex, media);
  const cell = 6;
  const offset = 16;
  let rects = '';

  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      const fill = colorMap[ch];
      if (!fill) {
        x++;
        continue;
      }
      let run = 1;
      while (x + run < row.length && row[x + run] === ch) {
        run++;
      }
      rects += `<rect x="${offset + x * cell}" y="${offset + y * cell}" width="${run * cell}" height="${cell}" fill="${fill}"/>`;
      x += run;
    }
  }

  return `<svg width="${size}" height="${size}" viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-hidden="true"><rect x="8" y="8" width="112" height="112" rx="26" fill="${iconBg}" shape-rendering="geometricPrecision"/><rect x="8" y="8" width="112" height="112" rx="26" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="2" shape-rendering="geometricPrecision"/><g>${rects}</g></svg>`;
}

export function renderMascotSvgDataUrl(settings, overrideAccentHex, media) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(renderMascotSvg(settings, 64, overrideAccentHex, media))}`;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function renderMascotImageData(settings, size = 32, overrideAccentHex, media) {
  const { iconBg, colorMap, rows } = resolveMascotRenderColors(settings, overrideAccentHex, media);
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  if (size <= 32) {
    const scale = Math.max(1, Math.floor(size / 16));
    drawRoundedRectPath(ctx, 0, 0, size, size, Math.max(2, Math.round(size * 0.2)));
    ctx.fillStyle = iconBg;
    ctx.fill();

    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        const fill = colorMap[row[x]];
        if (!fill) continue;
        ctx.fillStyle = fill;
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
    return ctx.getImageData(0, 0, size, size);
  }

  const pad = Math.round((8 / 128) * size);
  const box = size - pad * 2;
  const rx = Math.round((26 / 128) * size);
  drawRoundedRectPath(ctx, pad, pad, box, box, rx);
  ctx.fillStyle = iconBg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = Math.max(1, Math.round(size / 64));
  ctx.stroke();

  const offset = (16 / 128) * size;
  const cell = (6 / 128) * size;
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    const y0 = Math.round(offset + y * cell);
    const y1 = Math.round(offset + (y + 1) * cell);
    for (let x = 0; x < row.length; x++) {
      const fill = colorMap[row[x]];
      if (!fill) continue;
      const x0 = Math.round(offset + x * cell);
      const x1 = Math.round(offset + (x + 1) * cell);
      ctx.fillStyle = fill;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }

  return ctx.getImageData(0, 0, size, size);
}

export async function renderMascotPngDataUrl(settings, size = 128, overrideAccentHex, media) {
  const imageData = renderMascotImageData(settings, size, overrideAccentHex, media);
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.putImageData(imageData, 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}
