export const Theme = {
  colors: {
    // Pitch-Black Starfield Canvas & High-Contrast Surfaces
    bgVoid: '#000000',
    bgBase: '#050608',
    bgSurface: '#0a0b0f',
    bgSurface2: '#11131a',
    bgSurface3: '#181b24',

    // Signature White Box & Ink Tokens
    whiteBox: '#ffffff',
    whiteBoxEdge: '#94a3b8',
    whiteBoxText: '#000000',
    whiteBoxSub: '#475569',

    // Cobalt / Violet / Emerald / Amber Box Accents
    accent: '#5b8cff',
    accent2: '#7da5ff',
    accentSoft: 'rgba(91, 140, 255, 0.14)',
    accentMuted: '#93c5fd',

    flameCyan: '#5b8cff',
    flameSky: '#7da5ff',
    flameBlue: '#5b8cff',
    flameCobalt: '#3b66df',
    flameIndigo: '#5b8cff',
    flameViolet: '#a78bfa',

    // Semantic Status
    neonGreen: '#10b981',
    neonGreenGlow: 'rgba(16, 185, 129, 0.14)',
    neonAmber: '#f59e0b',
    neonAmberGlow: 'rgba(245, 158, 11, 0.14)',
    neonRed: '#f43f5e',
    neonRedGlow: 'rgba(244, 63, 94, 0.14)',

    // Crisp Hairline & Box Borders
    borderSubtle: '#1d212d',
    borderStrong: '#2c3345',
    borderGlass: '#2c3345',
    borderGlow: 'rgba(91, 140, 255, 0.35)',
    borderActive: '#ffffff',

    // High-Contrast Typography
    textPrimary: '#f8fafc',
    textSecondary: '#a1a8b8',
    textMuted: '#7e8798',
    textFlame: '#93c5fd',
  },
  shadows: {
    flameGlow: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.35,
      shadowRadius: 4,
      elevation: 2,
    },
    cardElevation: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.45,
      shadowRadius: 6,
      elevation: 3,
    },
  },
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 22,
    full: 999,
  },
};
