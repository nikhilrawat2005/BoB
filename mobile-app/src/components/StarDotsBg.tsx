import React from 'react';
import { StyleSheet, View } from 'react-native';

// Static pinpoint white star dots layered over pure #000000 deep space
const STARS = [
  { top: '3%', left: '7%', size: 1.5, opacity: 0.8 },
  { top: '7%', left: '26%', size: 1, opacity: 0.5 },
  { top: '5%', left: '48%', size: 2, opacity: 0.9 },
  { top: '8%', left: '79%', size: 1.5, opacity: 0.7 },
  { top: '12%', left: '15%', size: 1, opacity: 0.45 },
  { top: '15%', left: '61%', size: 1.5, opacity: 0.75 },
  { top: '18%', left: '91%', size: 1, opacity: 0.5 },
  { top: '22%', left: '34%', size: 2, opacity: 0.85 },
  { top: '24%', left: '11%', size: 1.5, opacity: 0.65 },
  { top: '28%', left: '73%', size: 1, opacity: 0.4 },
  { top: '31%', left: '84%', size: 1.5, opacity: 0.7 },
  { top: '35%', left: '19%', size: 1, opacity: 0.5 },
  { top: '38%', left: '52%', size: 2, opacity: 0.88 },
  { top: '41%', left: '6%', size: 1.5, opacity: 0.6 },
  { top: '45%', left: '94%', size: 1, opacity: 0.48 },
  { top: '49%', left: '39%', size: 1.5, opacity: 0.72 },
  { top: '53%', left: '87%', size: 1.5, opacity: 0.78 },
  { top: '57%', left: '17%', size: 1, opacity: 0.55 },
  { top: '61%', left: '68%', size: 2, opacity: 0.86 },
  { top: '65%', left: '36%', size: 1.5, opacity: 0.68 },
  { top: '69%', left: '92%', size: 1, opacity: 0.52 },
  { top: '73%', left: '9%', size: 1.5, opacity: 0.75 },
  { top: '77%', left: '56%', size: 1, opacity: 0.42 },
  { top: '81%', left: '25%', size: 1.5, opacity: 0.68 },
  { top: '85%', left: '81%', size: 2, opacity: 0.9 },
  { top: '89%', left: '44%', size: 1, opacity: 0.5 },
  { top: '93%', left: '14%', size: 1.5, opacity: 0.7 },
  { top: '96%', left: '71%', size: 1, opacity: 0.48 },
] as const;

export function StarDotsBg() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {STARS.map((s, idx) => (
        <View
          key={idx}
          style={{
            position: 'absolute',
            top: s.top,
            left: s.left,
            width: s.size,
            height: s.size,
            borderRadius: s.size,
            backgroundColor: '#ffffff',
            opacity: s.opacity,
          }}
        />
      ))}
    </View>
  );
}
