import React, {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Animated } from 'react-native';
import type {
  ShowNotificationParams,
  NotifierInterface,
  Notification,
  QueueMode,
  UpdateNotificationParams,
  ShowNotificationReturnType,
} from '../types';
import {
  NotifierRenderer,
  type NotifierRendererMethods,
} from './NotifierRenderer';
import { getNotificationParameters } from '../utils/getNotificationParameters';

interface NotifierManagerProps {
  defaultParams: RefObject<ShowNotificationParams>;
}

/** Component manages queue and exports methods to display/hide notification, and clear the queue
 * Responsibilities:
 * - manages queue and handle duplicates
 * - export methods "showNotification", "updateNotification", "shakeNotification", "isNotificationVisible", "hideNotification", "clearQueue", "updateById", "shakeById", "isVisibleById", "hideById", via reference
 * - set currentNotification state and use default parameters passed via props
 * - mount NotifierRenderer when call "showNotification", and unmount it when NotifierRenderer calls onHidden.
 */
const NotifierManagerComponent = React.forwardRef<
  NotifierInterface,
  NotifierManagerProps
>(({ defaultParams: defaultParamsProps }, ref) => {
  const currentNotificationId = useRef<string | number | null>(null);
  // true when the current notification is already hidden
  const isCurrentHidden = useRef(false);
  // "hideNotification" call that waits until the notification is rendered
  const pendingHide = useRef<{ callback?: Animated.EndCallback }>();
  const callStack = useRef<Array<Notification>>([]);
  const notificationRef = useRef<NotifierRendererMethods>(null);
  const [currentNotification, setCurrentNotification] =
    useState<Notification>();

  const hideNotification = useCallback((callback?: Animated.EndCallback) => {
    if (!currentNotificationId.current || isCurrentHidden.current) return;

    if (notificationRef.current) {
      notificationRef.current.hideNotification(callback);
    } else if (!pendingHide.current) {
      pendingHide.current = { callback };
    }
  }, []);

  const resetNotificationTimer = useCallback(() => {
    if (!currentNotificationId.current || isCurrentHidden.current) return;

    notificationRef.current?.resetTimer?.();
  }, []);

  const shakeNotification = useCallback(
    (resetTimerParam?: boolean) => {
      if (!currentNotificationId.current) return;

      if (resetTimerParam) resetNotificationTimer();
      notificationRef.current?.shake?.();
    },
    [resetNotificationTimer]
  );

  const updateNotification = useCallback(
    (newParams: UpdateNotificationParams<any>) => {
      if (!currentNotificationId.current) {
        return false;
      }

      setCurrentNotification((currentParams) => {
        if (!currentParams) return currentParams;
        return {
          // sets default values if some of the new parameters are "undefined"
          ...getNotificationParameters({
            defaultParamsProps,
            functionParams: {
              ...currentParams,
              ...newParams,
              duration: newParams.duration ?? currentParams.duration,
            },
          }),
          isHashId: false,
        };
      });
      // new duration is counted from the moment of the update
      if (newParams.duration !== undefined) {
        notificationRef.current?.updateDuration(newParams.duration);
      }
      return true;
    },
    [defaultParamsProps]
  );

  const isNotificationVisible = useCallback(
    () => !!currentNotificationId.current,
    []
  );

  const hideById = useCallback(
    (id: string | number, callback?: Animated.EndCallback) => {
      if (id !== currentNotificationId.current) {
        // it can wait in the queue
        callStack.current = callStack.current.filter((item) => item.id !== id);
        return;
      }
      return hideNotification(callback);
    },
    [hideNotification]
  );

  const updateById = useCallback(
    (id: string | number, params: UpdateNotificationParams<any>) => {
      if (id !== currentNotificationId.current) {
        const callStackItem = callStack.current.find((item) => item.id === id);
        if (callStackItem) {
          Object.assign(callStackItem, params, { isHashId: false });
        }
        return !!callStackItem;
      }
      return updateNotification(params);
    },
    [updateNotification]
  );

  const shakeById = useCallback(
    (id: string | number, resetTimerParam?: boolean) => {
      if (id !== currentNotificationId.current) return;
      return shakeNotification(resetTimerParam);
    },
    [shakeNotification]
  );

  const isVisibleById = useCallback(
    (id: string | number) => id === currentNotificationId.current,
    []
  );

  const getNotificationMethodsForId = useCallback(
    (id: string | number): ShowNotificationReturnType<any> => ({
      hide: (callback?: Animated.EndCallback) => hideById(id, callback),
      update: (params: UpdateNotificationParams<any>) => updateById(id, params),
      shake: (resetTimerParam?: boolean) => shakeById(id, resetTimerParam),
      isVisible: () => isVisibleById(id),
      id,
    }),
    [hideById, isVisibleById, shakeById, updateById]
  );

  const showNotification = useCallback(
    (functionParams: ShowNotificationParams) => {
      const { queueMode, duplicateBehavior, ...params } =
        getNotificationParameters({
          defaultParamsProps,
          functionParams,
        });

      if (currentNotificationId.current) {
        if (
          params.id === currentNotificationId.current &&
          !isCurrentHidden.current &&
          !pendingHide.current &&
          duplicateBehavior !== 'proceed'
        ) {
          if (params.isHashId && duplicateBehavior !== 'ignore') {
            // it looks the same, but callbacks can be different, e.g. "onPress" that opens another chat
            setCurrentNotification((current) =>
              current?.isHashId
                ? {
                    ...current,
                    onPress: params.onPress,
                    componentProps: params.componentProps,
                  }
                : current
            );
          }

          switch (duplicateBehavior) {
            case 'shake': {
              shakeNotification();
              break;
            }
            case 'shakeAndResetTimer': {
              shakeNotification(true);
              break;
            }
            case 'resetTimer':
              resetNotificationTimer();
          }

          return getNotificationMethodsForId(params.id);
        }

        if (isCurrentHidden.current || pendingHide.current) {
          // the current notification is already hiding, don't mix it up with the new one, which can have the same ID
          currentNotificationId.current = Math.random();
        }

        const queueAction: Record<QueueMode, () => void> = {
          standby: () => callStack.current.push(params),
          next: () => callStack.current.unshift(params),
          immediate: () => {
            callStack.current.unshift(params);
            hideNotification();
          },
          reset: () => {
            callStack.current = [params];
            hideNotification();
          },
        };
        queueAction[queueMode]?.();
        return getNotificationMethodsForId(params.id);
      }
      currentNotificationId.current = params.id;
      isCurrentHidden.current = false;
      pendingHide.current = undefined;
      setCurrentNotification(params);

      return getNotificationMethodsForId(params.id);
    },
    [
      defaultParamsProps,
      getNotificationMethodsForId,
      resetNotificationTimer,
      shakeNotification,
      hideNotification,
    ]
  );

  const clearQueue = useCallback(
    (hideDisplayedNotification?: boolean) => {
      callStack.current = [];

      if (hideDisplayedNotification) {
        hideNotification();
      }
    },
    [hideNotification]
  );

  // It is important that the methods below never change their reference
  // because it will break the order of refs to the Component
  useImperativeHandle(
    ref,
    () => ({
      showNotification,
      updateNotification,
      shakeNotification,
      isNotificationVisible,
      hideNotification,
      clearQueue,
      updateById,
      shakeById,
      isVisibleById,
      hideById,
    }),
    [
      showNotification,
      updateNotification,
      shakeNotification,
      isNotificationVisible,
      hideNotification,
      clearQueue,
      updateById,
      shakeById,
      isVisibleById,
      hideById,
    ]
  );

  const onHidden = useCallback(() => {
    isCurrentHidden.current = true;
    setCurrentNotification(undefined);
  }, []);

  useEffect(() => {
    if (currentNotification) {
      if (pendingHide.current) {
        const { callback } = pendingHide.current;
        pendingHide.current = undefined;
        notificationRef.current?.hideNotification(callback);
      }
      return;
    }
    // skip it on mount, other components could already call "showNotification" in their "useEffect"
    if (!isCurrentHidden.current) return;
    currentNotificationId.current = null;

    const nextNotification = callStack.current.shift();
    if (nextNotification) {
      showNotification(nextNotification);
    }
  }, [showNotification, currentNotification]);

  return currentNotification ? (
    <NotifierRenderer
      notification={currentNotification}
      onHiddenCallback={onHidden}
      ref={notificationRef}
    />
  ) : null;
});

export const NotifierManager = memo(NotifierManagerComponent);

NotifierManagerComponent.displayName = 'ForwardRef(NotifierManager)';
NotifierManager.displayName = 'Memo(NotifierManager)';
