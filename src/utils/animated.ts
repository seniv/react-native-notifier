import type { Animated } from 'react-native';

// without the explicit type the built types use a name that doesn't exist in old versions of React Native
export const clamp = (
  value: Animated.Value,
  min: number,
  max: number
): Animated.AnimatedInterpolation<number> =>
  value.interpolate({
    inputRange: [min, max],
    outputRange: [min, max],
    extrapolate: 'clamp',
  });
