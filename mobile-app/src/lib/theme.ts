export const Theme = {
  colors: {
    // Refined Obsidian Base Canvas
    bgVoid: '#0b0d10',
    bgBase: '#0f1217',
    bgSurface: '#141820',
    bgSurface2: '#1a1f29',
    bgSurface3: '#222733',

    // Calm Studio Indigo & Neutral Accents
    flameCyan: '#4f7df3',
    flameSky: '#6b93f8',
    flameBlue: '#4f7df3',
    flameCobalt: '#3f6be0',
    flameIndigo: '#4f7df3',
    flameViolet: '#6b93f8',

    // Signals & Accents
    neonGreen: '#22c55e',
    neonGreenGlow: 'rgba(34, 197, 94, 0.12)',
    neonAmber: '#f59e0b',
    neonAmberGlow: 'rgba(245, 158, 11, 0.12)',
    neonRed: '#ef4444',
    neonRedGlow: 'rgba(239, 68, 68, 0.12)',

    // Borders & Hairlines
    borderSubtle: '#222733',
    borderGlass: '#262d3b',
    borderGlow: 'rgba(79, 125, 243, 0.25)',
    borderActive: '#4f7df3',

    // Typography
    textPrimary: '#f3f4f6',
    textSecondary: '#a1a1aa',
    textMuted: '#71717a',
    textFlame: '#6b93f8',
  },
  shadows: {
    flameGlow: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.25,
      shadowRadius: 6,
      elevation: 3,
    },
    cardElevation: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.5,
      shadowRadius: 8,
      elevation: 4,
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
