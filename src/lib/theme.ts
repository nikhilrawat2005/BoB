export const Theme = {
  colors: {
    // Void Base Canvas
    bgVoid: '#040508',
    bgBase: '#080a10',
    bgSurface: '#0d111b',
    bgSurface2: '#131826',
    bgSurface3: '#1a2236',

    // Abyssal Blue Flame Energy
    flameCyan: '#00f2fe',
    flameSky: '#38bdf8',
    flameBlue: '#4facfe',
    flameCobalt: '#3b82f6',
    flameIndigo: '#6366f1',
    flameViolet: '#a855f7',

    // Signals & Accents
    neonGreen: '#10b981',
    neonGreenGlow: 'rgba(16, 185, 129, 0.15)',
    neonAmber: '#f59e0b',
    neonAmberGlow: 'rgba(245, 158, 11, 0.15)',
    neonRed: '#f43f5e',
    neonRedGlow: 'rgba(244, 63, 94, 0.15)',

    // Borders & Hairlines
    borderSubtle: '#151b2a',
    borderGlass: 'rgba(56, 189, 248, 0.14)',
    borderGlow: 'rgba(0, 242, 254, 0.35)',
    borderActive: '#38bdf8',

    // Typography
    textPrimary: '#f8fafc',
    textSecondary: '#94a3b8',
    textMuted: '#64748b',
    textFlame: '#38bdf8',
  },
  shadows: {
    flameGlow: {
      shadowColor: '#00f2fe',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.3,
      shadowRadius: 10,
      elevation: 6,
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
