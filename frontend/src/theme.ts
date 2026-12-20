import { createTheme } from '@mui/material/styles';

/**
 * Dark operations-dashboard theme for Material UI: neutral surfaces, one blue
 * accent for actions, and the five risk colours (src/lib/risk.ts) reserved for
 * risk only.
 */
export const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#58a6ff' },
    success: { main: '#22c55e' },
    error: { main: '#f87171' },
    background: { default: '#0d1117', paper: '#161b22' },
    text: { primary: '#e6edf3', secondary: '#9ba8b8' },
    divider: '#30363d',
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: "'Fira Sans', system-ui, -apple-system, 'Segoe UI', sans-serif",
    fontSize: 14,
    h1: { fontSize: '1.125rem', fontWeight: 700, lineHeight: 1.25 },
    h2: { fontSize: '0.9375rem', fontWeight: 600, lineHeight: 1.4 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiButton: { defaultProps: { disableElevation: true } },
    // Dark-mode Paper lightens with elevation by default; keep surfaces flat.
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiTextField: { defaultProps: { fullWidth: true } },
    MuiTooltip: { defaultProps: { arrow: true } },
    MuiTableCell: { styleOverrides: { root: { borderColor: '#30363d' } } },
  },
});

/** Monospace stack for numbers, so digits line up in columns. */
export const MONO = "'Fira Code', ui-monospace, 'SF Mono', Menlo, monospace";
