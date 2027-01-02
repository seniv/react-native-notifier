import { memo, useCallback } from 'react';
import { View } from 'react-native';
import type {
  AnimationEndCallback,
  AnimationFunctionParams,
  Notification,
  ViewWithOffsetsComponent,
} from '../types';
import { useOffsets } from '../hooks/useOffsets';

interface RenderComponentWithOffsetsProps {
  notification: Notification;
  hide: (callback?: AnimationEndCallback) => void;
  animationFunctionParams: AnimationFunctionParams;
}
export const RenderComponentWithOffsets = memo(
  ({
    notification,
    animationFunctionParams,
    hide,
  }: RenderComponentWithOffsetsProps) => {
    const offsets = useOffsets(notification);

    const ViewWithOffsets = useCallback<ViewWithOffsetsComponent>(
      ({ style, mode = 'padding', ...props }) => (
        <View
          style={[
            {
              [`${mode}Top`]: offsets.top,
              [`${mode}Right`]: offsets.right,
              [`${mode}Bottom`]: offsets.bottom,
              [`${mode}Left`]: offsets.left,
            },
            style,
          ]}
          {...props}
        />
      ),
      // "offsets" is a new object on every render, and new ViewWithOffsets would re-mount everything inside of it
      [offsets.top, offsets.right, offsets.bottom, offsets.left]
    );

    const { Component } = notification;

    return (
      <Component
        title={notification.title}
        description={notification.description}
        offsets={offsets}
        ViewWithOffsets={ViewWithOffsets}
        hide={hide}
        animationFunctionParams={animationFunctionParams}
        {...notification.componentProps}
      />
    );
  }
);
