export const Theme = {
  colors: {
    // Obsidian Slate Canvas & Surfaces (DESIGN.md)
    bgVoid: '#0b0d10',
    bgBase: '#0f1217',
    bgSurface: '#141820',
    bgSurface2: '#1a1f29',
    bgSurface3: '#222733',

    // Restrained Steel Indigo Accents (DESIGN.md)
    accent: '#4f7df3',
    accent2: '#6b93f8',
    accentSoft: 'rgba(79, 125, 243, 0.12)',
    accentMuted: '#93b4fa',

    flameCyan: '#4f7df3',
    flameSky: '#6b93f8',
    flameBlue: '#4f7df3',
    flameCobalt: '#3f6be0',
    flameIndigo: '#4f7df3',
    flameViolet: '#6b93f8',

    // Semantic Status
    neonGreen: '#22c55e',
    neonGreenGlow: 'rgba(34, 197, 94, 0.12)',
    neonAmber: '#f59e0b',
    neonAmberGlow: 'rgba(245, 158, 11, 0.12)',
    neonRed: '#ef4444',
    neonRedGlow: 'rgba(239, 68, 68, 0.12)',

    // Hairline Borders
    borderSubtle: '#222733',
    borderStrong: '#2d3444',
    borderGlass: '#2d3444',
    borderGlow: 'rgba(79, 125, 243, 0.25)',
    borderActive: '#4f7df3',

    // Typography
    textPrimary: '#f3f4f6',
    textSecondary: '#a1a1aa',
    textMuted: '#71717a',
    textFlame: '#93b4fa',
  },
  shadows: {
    flameGlow: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.15,
      shadowRadius: 3,
      elevation: 1,
    },
    cardElevation: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.22,
      shadowRadius: 4,
      elevation: 2,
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
