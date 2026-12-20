import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';

import type { Checkpoint, RiskSlug, RouteOption } from '../api/types';
import { formatDayTime } from '../lib/format';
import { riskColor, riskLabel } from '../lib/risk';
import { MONO } from '../theme';
import { RiskDot } from './RouteCard';

interface Props {
  route: RouteOption;
  onFocusCheckpoint: (checkpoint: Checkpoint) => void;
}

const numeric = { fontFamily: MONO, fontVariantNumeric: 'tabular-nums' } as const;
const cell = { px: 0.75, py: 0.75, fontSize: 12.5, whiteSpace: 'nowrap' } as const;

function Value({
  value,
  digits,
  level,
}: {
  value: number | null;
  digits: number;
  level: RiskSlug | null;
}) {
  if (value === null) return <>–</>;
  // Colour marks a reading above Low; the Risk column always names the level in words.
  const elevated = level !== null && level !== 'low';
  return (
    <Box component="span" sx={elevated ? { color: riskColor(level) } : undefined}>
      {value.toFixed(digits)}
    </Box>
  );
}

function Unit({ children }: { children: string }) {
  return (
    <Box component="small" sx={{ display: 'block', fontWeight: 400, lineHeight: 1.2 }}>
      {children}
    </Box>
  );
}

export function CheckpointTable({ route, onFocusCheckpoint }: Props) {
  return (
    <Box component="section" aria-labelledby="checkpoints-title">
      <Typography id="checkpoints-title" variant="h2" sx={{ mb: 1 }}>
        {route.name} checkpoints{' '}
        <Typography component="span" color="text.secondary">
          ({route.checkpoints.length})
        </Typography>
      </Typography>
      <TableContainer
        component={Paper}
        variant="outlined"
        sx={{ maxHeight: 340, bgcolor: 'background.default' }}
      >
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow
              sx={{
                '& th': {
                  ...cell,
                  bgcolor: '#1c2430',
                  color: 'text.secondary',
                  fontWeight: 600,
                  verticalAlign: 'bottom',
                },
              }}
            >
              <TableCell align="right">Mile</TableCell>
              <TableCell>ETA</TableCell>
              <TableCell align="right">
                Wind <Unit>mph</Unit>
              </TableCell>
              <TableCell align="right">
                Rain <Unit>in/h</Unit>
              </TableCell>
              <TableCell align="right">
                Snow <Unit>in/h</Unit>
              </TableCell>
              <TableCell>Risk</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {route.checkpoints.map((checkpoint) => (
              <TableRow key={checkpoint.index} hover sx={{ '& td': cell }}>
                <TableCell align="right" sx={numeric}>
                  <Link
                    component="button"
                    type="button"
                    underline="hover"
                    onClick={() => onFocusCheckpoint(checkpoint)}
                    aria-label={`Show mile ${Math.round(checkpoint.mile)} on the map`}
                    // Padding enlarges the tap target without changing the row height much.
                    sx={{ ...numeric, fontSize: 'inherit', px: 0.75, py: 0.5, mx: -0.75, my: -0.5 }}
                  >
                    {Math.round(checkpoint.mile)}
                  </Link>
                </TableCell>
                <TableCell>{formatDayTime(checkpoint.eta)}</TableCell>
                <TableCell align="right" sx={numeric}>
                  <Value value={checkpoint.wind_mph} digits={0} level={checkpoint.wind_level} />
                </TableCell>
                <TableCell align="right" sx={numeric}>
                  <Value value={checkpoint.rain_in_per_hr} digits={2} level={checkpoint.rain_level} />
                </TableCell>
                <TableCell align="right" sx={numeric}>
                  <Value value={checkpoint.snow_in_per_hr} digits={2} level={checkpoint.snow_level} />
                </TableCell>
                <TableCell>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    <RiskDot color={riskColor(checkpoint.level)} />
                    <span>{riskLabel(checkpoint.level)}</span>
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
