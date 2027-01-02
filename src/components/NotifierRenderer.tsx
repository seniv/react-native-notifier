import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import {
  PanGestureHandler,
  State,
  TouchableWithoutFeedback,
  type PanGestureHandlerStateChangeEvent,
} from 'react-native-gesture-handler';
import { Animated, View, type ViewInstance } from 'react-native';
import { styles, positionStyles } from '../styles';
import {
  AnimationState,
  type AnimationEndCallback,
  type Notification,
} from '../types';
import { getSwipedOutDirection } from '../utils/animationDirection';
import { RenderComponentWithOffsets } from './RenderComponentWithOffsets';
import { useShaking } from '../hooks/useShaking';
import { useLayout } from '../hooks/useLayout';
import { useSwipeAnimationValues } from '../hooks/useSwipeAnimationValues';
import { FullWindowOverlay } from './FullWindowOverlay';

export interface NotifierRendererMethods {
  hideNotification(callback?: AnimationEndCallback): void;
  shake(): void;
  resetTimer(): void;
  updateDuration(duration: number): void;
}
interface NotifierRendererProps {
  notification: Notification;
  onHiddenCallback: () => void;
}
/**
 * Component that is responsible for displaying one notification on the Screen and all user interaction.
 *
 * Lifecycle:
 * 1. Component gets mounted in hidden state
 * 2. Synchronously calculate layout using "useLayout" hook, set component dimensions (height, width, hidden values)
 * 3. Start "showing" animation in useEffect
 * 4. When notification is shown, start "hiding" timer if needed, handle user interaction such as press or gesture
 * 5. Start "hiding" animation when timer is finished or by user interaction
 * 6. When notification is hidden, call "onHiddenCallback" method after which this component will be unmounted
 */
const NotifierRendererComponent = forwardRef<
  NotifierRendererMethods,
  NotifierRendererProps
>(({ notification, onHiddenCallback }, notificationRef) => {
  const ref = useRef<ViewInstance>(null);
  const {
    layoutAnimationValues,
    onLayout,
    updateHiddenValueByDirection,
    isLayoutReady,
  } = useLayout(notification, ref);
  const { shake, shakingAnimationValues } = useShaking(notification);

  const { onGestureEvent, resetSwipeAnimation, swipeAnimationValues } =
    useSwipeAnimationValues(notification);

  const animationState = useRef(
    new Animated.Value(AnimationState.Hidden)
  ).current;
  const hideTimerRef = useRef<ReturnType<typeof setTimeout>>(null);
  const isHidingRef = useRef(false);
  const isShownRef = useRef(false);
  const isDraggingRef = useRef(false);

  // the notification can be updated while the timer or animation is running, so they should use parameters from this ref
  const latestNotification = useRef(notification);
  useLayoutEffect(() => {
    latestNotification.current = notification;
  }, [notification]);

  const onStartHiding = () => {
    clearTimeout(hideTimerRef.current);
    // should be called last, because it can show or hide notifications
    latestNotification.current.onStartHiding?.();
  };

  const onHidingAnimationFinished = () => {
    // it was shown again
    // don't check "finished" here, the animation can also be stopped by StrictMode or when the screen is frozen
    if (!isHidingRef.current) return;
    onHiddenCallback();
    // should be called last, because it can show the same notification again
    latestNotification.current.onHidden?.();
  };

  const hideNotification = (callback?: AnimationEndCallback) => {
    if (isHidingRef.current) return;
    isHidingRef.current = true;

    const { exitTo, hideAnimationConfig } = latestNotification.current;
    updateHiddenValueByDirection(exitTo);

    Animated[hideAnimationConfig.method](animationState, {
      useNativeDriver: true,
      ...hideAnimationConfig.config,
      toValue: AnimationState.Hidden,
    }).start((result) => {
      onHidingAnimationFinished();
      callback?.(result);
    });

    onStartHiding();
  };

  const setHideTimer = () => {
    const { duration } = latestNotification.current;
    clearTimeout(hideTimerRef.current);
    // the timer works only when the notification is completely shown and the user doesn't drag it
    if (!isShownRef.current || isDraggingRef.current) return;
    if (duration && !isNaN(duration)) {
      hideTimerRef.current = setTimeout(hideNotification, duration);
    }
  };

  const startShowAnimation = () => {
    Animated[notification.showAnimationConfig.method](animationState, {
      useNativeDriver: true,
      ...notification.showAnimationConfig.config,
      toValue: AnimationState.Shown,
    }).start(() => {
      // it's already hiding, or it was completely shown before
      if (isHidingRef.current || isShownRef.current) return;
      isShownRef.current = true;
      setHideTimer();
      latestNotification.current.onShown?.();
    });
  };

  const resetTimer = () => {
    setHideTimer();
    resetSwipeAnimation();
    // show it again if it's hiding
    if (isHidingRef.current) {
      isHidingRef.current = false;
      animationState.stopAnimation();
      // otherwise it will be started when the layout is ready
      if (isLayoutReady) startShowAnimation();
    }
  };

  const updateDuration = (duration: number) => {
    latestNotification.current = { ...latestNotification.current, duration };
    if (!isHidingRef.current) setHideTimer();
  };

  useImperativeHandle(notificationRef, () => ({
    hideNotification,
    shake,
    resetTimer,
    updateDuration,
  }));

  useEffect(() => {
    // Don't start the animation if layout still not ready (width / height of the component)
    // or if "hideNotification" method was called before show notification animation started.
    if (isHidingRef.current || !isLayoutReady) return;

    startShowAnimation();
    // effects can run again (e.g. inside of <Activity>), start the timer that was stopped by the cleanup
    setHideTimer();

    return () => {
      clearTimeout(hideTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLayoutReady]);

  useEffect(() => {
    return () => {
      clearTimeout(hideTimerRef.current);
    };
  }, []);

  const onHandlerStateChange = ({
    nativeEvent,
  }: PanGestureHandlerStateChangeEvent) => {
    isDraggingRef.current = nativeEvent.state === State.ACTIVE;
    if (isDraggingRef.current) {
      clearTimeout(hideTimerRef.current);
    }
    if (nativeEvent.oldState !== State.ACTIVE || isHidingRef.current) {
      return;
    }
    setHideTimer();

    const swipedOutDirection = getSwipedOutDirection({
      swipeDirection: notification.swipeDirection,
      swipePixelsToClose: notification.swipePixelsToClose,
      translationX: nativeEvent.translationX,
      translationY: nativeEvent.translationY,
    });

    if (swipedOutDirection === 'none') {
      resetSwipeAnimation();
      return;
    }

    isHidingRef.current = true;
    updateHiddenValueByDirection(swipedOutDirection);

    Animated[notification.swipeOutAnimationConfig.method](animationState, {
      useNativeDriver: true,
      ...notification.swipeOutAnimationConfig.config,
      toValue: AnimationState.Hidden,
    }).start(onHidingAnimationFinished);

    onStartHiding();
  };

  const onPress = () => {
    notification.onPress?.();
    if (notification.hideOnPress !== false) {
      hideNotification();
    }
  };

  const animationFunctionParams = useMemo(
    () => ({
      swipeDirection: notification.swipeDirection,
      animationState,
      ...layoutAnimationValues,
      ...swipeAnimationValues,
      ...shakingAnimationValues,
    }),
    [
      animationState,
      layoutAnimationValues,
      notification.swipeDirection,
      shakingAnimationValues,
      swipeAnimationValues,
    ]
  );
  const { animationFunction } = notification;
  const animationStyle = useMemo(
    () => animationFunction(animationFunctionParams),
    [animationFunction, animationFunctionParams]
  );

  return (
    <FullWindowOverlay
      position={notification.position}
      useOverlay={notification.useRNScreensOverlay}
      viewStyle={notification.rnScreensOverlayViewStyle}
    >
      <PanGestureHandler
        enabled={notification.swipeDirection !== 'none'}
        onGestureEvent={onGestureEvent}
        onHandlerStateChange={onHandlerStateChange}
      >
        <Animated.View
          {...notification.containerProps}
          ref={ref}
          style={[
            styles.container,
            positionStyles[notification.position],
            notification.containerStyle,
            animationStyle,
          ]}
        >
          <TouchableWithoutFeedback onPress={onPress}>
            <View ref={ref} onLayout={onLayout}>
              <RenderComponentWithOffsets
                notification={notification}
                hide={hideNotification}
                animationFunctionParams={animationFunctionParams}
              />
            </View>
          </TouchableWithoutFeedback>
        </Animated.View>
      </PanGestureHandler>
    </FullWindowOverlay>
  );
});

export const NotifierRenderer = memo(NotifierRendererComponent);

NotifierRendererComponent.displayName = 'ForwardRef(NotifierRenderer)';
NotifierRenderer.displayName = 'Memo(NotifierRenderer)';
