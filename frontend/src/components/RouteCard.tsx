import AccessTimeIcon from '@mui/icons-material/AccessTime';
import BlockIcon from '@mui/icons-material/Block';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import NearMeIcon from '@mui/icons-material/NearMe';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import type { RouteOption } from '../api/types';
import { formatDayTime, formatDuration, formatMiles } from '../lib/format';
import { RISK_COLOR, RISK_LABEL, RISK_ORDER, UNKNOWN_COLOR, UNKNOWN_LABEL, riskLabel } from '../lib/risk';
import { MONO } from '../theme';

interface Props {
  route: RouteOption;
  recommended: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
}

export function RiskDot({ color }: { color: string }) {
  return (
    <Box
      component="span"
      aria-hidden="true"
      sx={{ flex: 'none', width: 10, height: 10, borderRadius: '50%', bgcolor: color }}
    />
  );
}

export function RouteCard({ route, recommended, selected, onSelect }: Props) {
  const { summary } = route;
  const bars = [
    ...RISK_ORDER.map((level) => ({
      key: level as string,
      label: RISK_LABEL[level],
      color: RISK_COLOR[level],
      miles: summary.miles_by_level[level],
    })),
    { key: 'unknown', label: UNKNOWN_LABEL, color: UNKNOWN_COLOR, miles: summary.unknown_miles },
  ].filter((bar) => bar.miles > 0);
  const noTravel = summary.miles_by_level.no_travel > 0;

  return (
    <Card
      component="li"
      variant="outlined"
      sx={{
        listStyle: 'none',
        bgcolor: selected ? '#101824' : 'background.default',
        borderColor: selected ? 'primary.main' : 'divider',
        boxShadow: selected ? (theme) => `inset 0 0 0 1px ${theme.palette.primary.main}` : 'none',
        transition: 'border-color 180ms, background-color 180ms',
      }}
    >
      <CardActionArea
        onClick={() => onSelect(route.id)}
        aria-pressed={selected}
        sx={{ p: 2, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 1.5 }}
      >
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Avatar
            aria-label={`Rank ${route.rank}`}
            sx={{
              width: 24,
              height: 24,
              fontSize: 12,
              fontFamily: MONO,
              fontWeight: 600,
              bgcolor: 'action.selected',
              color: 'text.primary',
            }}
          >
            {route.rank}
          </Avatar>
          <Typography sx={{ fontSize: 16, fontWeight: 600, mr: 'auto' }}>{route.name}</Typography>
          {recommended && (
            <Chip
              size="small"
              color="success"
              variant="outlined"
              icon={<EmojiEventsIcon />}
              label="Recommended"
            />
          )}
          {route.tags.map((tag) => (
            <Chip key={tag} size="small" variant="outlined" label={tag} />
          ))}
        </Stack>

        <Stack
          direction="row"
          useFlexGap
          sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}
        >
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <AccessTimeIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <Typography sx={{ fontSize: 16, fontWeight: 600 }}>
              {formatDuration(route.duration_seconds)}
            </Typography>
          </Stack>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <NearMeIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <Typography variant="body2">{formatMiles(route.distance_miles)}</Typography>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto' }}>
            Arrive {formatDayTime(route.arrival)}
          </Typography>
        </Stack>

        {/* The bar is decorative: the same numbers follow as text. */}
        <Box
          aria-hidden="true"
          sx={{ display: 'flex', gap: '2px', height: 8, borderRadius: 4, overflow: 'hidden' }}
        >
          {bars.map((bar) => (
            <Box key={bar.key} sx={{ flexGrow: bar.miles, minWidth: 4, bgcolor: bar.color }} />
          ))}
        </Box>

        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 0.5 }}>
          {bars.map((bar) => (
            <Stack key={bar.key} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
              <RiskDot color={bar.color} />
              <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13 }}>
                {bar.label}{' '}
                <Box component="b" sx={{ color: 'text.primary', fontFamily: MONO, fontWeight: 500 }}>
                  {formatMiles(bar.miles)}
                </Box>
              </Typography>
            </Stack>
          ))}
        </Stack>

        <Divider />

        <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1.5 }}>
          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13 }}>
            Average risk{' '}
            <Box component="b" sx={{ color: 'text.primary' }}>
              {summary.average_risk.toFixed(2)}
            </Box>{' '}
            / 4
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13 }}>
            Worst{' '}
            <Box component="b" sx={{ color: 'text.primary' }}>
              {riskLabel(summary.worst_level)}
            </Box>
          </Typography>
        </Stack>

        {noTravel && (
          <Alert
            severity="warning"
            icon={<BlockIcon fontSize="inherit" />}
            sx={{
              py: 0,
              fontSize: 13,
              bgcolor: 'rgba(192, 38, 211, 0.14)',
              color: '#f0abfc',
              '& .MuiAlert-icon': { color: '#f0abfc' },
            }}
          >
            Includes No Travel conditions: do not drive this route as planned.
          </Alert>
        )}
      </CardActionArea>
    </Card>
  );
}
