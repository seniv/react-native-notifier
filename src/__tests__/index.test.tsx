import 'react-native-gesture-handler/jestSetup';
import { Activity, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Button,
  NativeModules,
  Text,
  View,
  type ViewInstance,
} from 'react-native';
import { State } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import {
  Notifier,
  NotifierComponents,
  NotifierRoot,
  NotifierWrapper,
  type AnimationConfig,
  type NotifierComponentProps,
  type ShowNotificationParams,
} from '../index';

// "mock" prefix is required to be able to use the variable inside of "jest.mock"
let mockFabricEnabled = false;
jest.mock('../constants', () => ({
  MAX_VALUE: 9999,
  get FABRIC_ENABLED() {
    return mockFabricEnabled;
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock(
  'react-native-screens',
  () => ({
    FullWindowOverlay: ({ children }: { children: ReactNode }) => children,
  }),
  { virtual: true }
);

// native methods of "View" are mocked by React Native
const { measureInWindow } = (View as any).prototype;

// React Native ends all mocked animations in 16 ms and doesn't stop them, but it's important for these tests
const mockNativeAnimations = () => {
  const { startAnimatingNode, stopAnimation } =
    NativeModules.NativeAnimatedModule;
  const running = new Map<number, () => void>();

  startAnimatingNode.mockImplementation(
    (
      id: number,
      _node: number,
      { frames = [] }: { frames?: number[] },
      onEnd: (result: { finished: boolean }) => void
    ) => {
      const end = (finished: boolean) => {
        clearTimeout(timer);
        running.delete(id);
        onEnd({ finished });
      };
      const timer = setTimeout(() => end(true), frames.length * 16);
      running.set(id, () => end(false));
    }
  );
  stopAnimation.mockImplementation((id: number) => running.get(id)?.());
};

const ANIMATION_DURATION = 100;
const animationConfig: AnimationConfig = {
  method: 'timing',
  config: { duration: ANIMATION_DURATION },
};
// a bit more than the animation needs, to not depend on the exact number of frames
const ANIMATION = ANIMATION_DURATION + 50;

interface TestNotificationProps {
  title?: string;
  color?: string;
  icon?: object;
  onButtonPress?: () => void;
}
const TestNotification = ({
  title,
  color,
  onButtonPress,
}: TestNotificationProps) => (
  <>
    <Text testID="title" style={{ color }}>
      {title}
    </Text>
    {onButtonPress && <Button title="button" onPress={onButtonPress} />}
  </>
);

const show = (
  title: string,
  params?: Omit<ShowNotificationParams<typeof TestNotification>, 'Component'>
) =>
  Notifier.showNotification({
    title,
    duration: 0,
    Component: TestNotification,
    ...params,
  })!;

// Platforms are different in the way how dimensions of the notification are measured
describe.each([
  { platform: 'new architecture', isFabric: true },
  { platform: 'web', isFabric: false },
])('$platform', ({ isFabric }) => {
  const renderNotifier = (children?: ReactNode) =>
    render(
      <NotifierWrapper
        showAnimationConfig={animationConfig}
        hideAnimationConfig={animationConfig}
        swipeOutAnimationConfig={animationConfig}
        containerProps={{ testID: 'notification' }}
      >
        {children}
      </NotifierWrapper>
    );

  const wait = async (ms: number) => {
    for (let passed = 0; passed < ms; passed += 10) {
      // there is no native side that would call "onLayout"
      for (const title of screen.queryAllByTestId('title')) {
        await fireEvent(title, 'layout');
      }
      await act(() => jest.advanceTimersByTime(10));
    }
  };

  const visible = () =>
    screen.queryAllByTestId('title').map(({ children }) => children.join(''));

  const press = () => fireEvent.press(screen.getByTestId('title'));

  const changeGestureState = (state: State, oldState: State, y: number) => {
    const notification = screen.getByTestId('notification');
    return fireEvent(notification, 'gestureHandlerStateChange', {
      nativeEvent: {
        handlerTag: notification.props.handlerTag,
        state,
        oldState,
        translationX: 0,
        translationY: y,
      },
    });
  };
  const startDragging = () => changeGestureState(State.ACTIVE, State.BEGAN, 0);
  const release = (y: number) => changeGestureState(State.END, State.ACTIVE, y);

  beforeEach(() => {
    jest.useFakeTimers();
    mockNativeAnimations();
    mockFabricEnabled = isFabric;
    measureInWindow.mockImplementation(
      (callback: (...args: number[]) => void) => callback(0, 0, 400, 80)
    );
  });

  describe('basic behavior', () => {
    it('hides the notification when "duration" is over', async () => {
      const onShown = jest.fn();
      const onHidden = jest.fn();
      await renderNotifier();

      await act(() => {
        show('first', { duration: 1000, onShown, onHidden });
      });
      await wait(ANIMATION);
      expect(onShown).toHaveBeenCalledTimes(1);

      await wait(800);
      expect(visible()).toEqual(['first']);

      await wait(200 + ANIMATION);
      expect(visible()).toEqual([]);
      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(Notifier.isNotificationVisible()).toBe(false);
    });

    it('shows queued notifications one by one', async () => {
      await renderNotifier();

      await act(() => {
        show('first', { duration: 500 });
      });
      await wait(ANIMATION);
      await act(() => {
        show('second', { duration: 500, queueMode: 'standby' });
        show('third', { duration: 500, queueMode: 'standby' });
      });

      await wait(300);
      expect(visible()).toEqual(['first']);
      await wait(500);
      expect(visible()).toEqual(['second']);
      await wait(500 + 2 * ANIMATION);
      expect(visible()).toEqual(['third']);
      await wait(500 + 2 * ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('hides the notification by swipe', async () => {
      const onHidden = jest.fn();
      await renderNotifier();

      await act(() => {
        show('first', { onHidden });
      });
      await wait(ANIMATION);
      await startDragging();
      await release(-50);
      await wait(ANIMATION);

      expect(visible()).toEqual([]);
      expect(onHidden).toHaveBeenCalledTimes(1);
    });

    it('does not hide the notification by press when "hideOnPress" is false', async () => {
      const onPress = jest.fn();
      await renderNotifier();

      await act(() => {
        show('first', { hideOnPress: false, onPress });
      });
      await wait(ANIMATION);
      await press();
      await wait(ANIMATION);

      expect(onPress).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['first']);
    });

    it('starts the timer after the "showing" animation, even if "duration" is shorter', async () => {
      const events: string[] = [];
      await renderNotifier();

      await act(() => {
        show('first', {
          duration: ANIMATION_DURATION / 5,
          onShown: () => events.push('onShown'),
          onStartHiding: () => events.push('onStartHiding'),
        });
      });
      await wait(3 * ANIMATION);

      expect(events).toEqual(['onShown', 'onStartHiding']);
      expect(visible()).toEqual([]);
    });

    it('does not mount the content again when it is updated or shown again', async () => {
      const onMount = jest.fn();
      const Content = () => {
        useEffect(() => onMount(), []);
        return <TestNotification />;
      };
      const Custom = ({ ViewWithOffsets }: NotifierComponentProps) => (
        <ViewWithOffsets>
          <Content />
        </ViewWithOffsets>
      );
      const showCustom = () =>
        Notifier.showNotification({ Component: Custom, duration: 0 });
      await renderNotifier();

      await act(() => {
        showCustom();
      });
      await wait(ANIMATION);
      await act(() => {
        showCustom();
      });
      await act(() => {
        Notifier.updateNotification({ title: 'updated' });
      });
      await wait(ANIMATION);

      expect(onMount).toHaveBeenCalledTimes(1);
    });
  });

  describe('user holds the notification', () => {
    it('is not hidden by the timer until it is released', async () => {
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { duration: 500 });
      });
      await wait(ANIMATION);
      await startDragging();
      await wait(1000);
      await act(() => {
        notification.update({ duration: 300 });
      });
      await wait(1000);
      expect(visible()).toEqual(['first']);

      await release(0);
      await wait(300 + ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('is not hidden by the timer when dragging started before it was completely shown', async () => {
      await renderNotifier();

      await act(() => {
        show('first', { duration: 500 });
      });
      await wait(ANIMATION_DURATION / 2);
      await startDragging();
      await wait(1000);

      expect(visible()).toEqual(['first']);
    });

    it('calls "onStartHiding" once when it is swiped while hiding', async () => {
      const onStartHiding = jest.fn();
      const onHidden = jest.fn();
      await renderNotifier();

      await act(() => {
        show('first', { onStartHiding, onHidden });
      });
      await wait(ANIMATION);
      await startDragging();
      await act(() => Notifier.hideNotification());
      await wait(ANIMATION_DURATION / 2);
      await release(-50);
      await wait(ANIMATION);

      expect(onStartHiding).toHaveBeenCalledTimes(1);
      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual([]);
    });
  });

  describe('queue', () => {
    it('shows the notification with "next" before other queued notifications', async () => {
      await renderNotifier();

      await act(() => {
        show('first');
        show('second', { queueMode: 'standby' });
        show('third', { queueMode: 'next' });
      });
      await wait(ANIMATION);
      await act(() => Notifier.hideNotification());
      await wait(2 * ANIMATION);

      expect(visible()).toEqual(['third']);
    });

    it('is cleared by "clearQueue"', async () => {
      await renderNotifier();

      await act(() => {
        show('first');
        show('second', { queueMode: 'standby' });
      });
      await wait(ANIMATION);
      await act(() => Notifier.clearQueue());
      await wait(ANIMATION);
      expect(visible()).toEqual(['first']);

      await act(() => {
        show('second', { queueMode: 'standby' });
      });
      await act(() => Notifier.clearQueue(true));
      await wait(2 * ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('does not show the notification that was hidden while it waited in the queue', async () => {
      let second!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        show('first');
        second = show('second', { queueMode: 'standby' });
        show('third', { queueMode: 'standby' });
      });
      await wait(ANIMATION);
      await act(() => second.hide());
      expect(visible()).toEqual(['first']);
      await act(() => Notifier.hideNotification());
      await wait(2 * ANIMATION);

      expect(visible()).toEqual(['third']);
    });

    it('keeps the same notification in the queue when the visible one is hidden', async () => {
      let first!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        first = show('first', { id: 'first' });
        show('first', {
          id: 'first',
          queueMode: 'standby',
          duplicateBehavior: 'proceed',
        });
      });
      await wait(ANIMATION);
      await act(() => first.hide());
      await wait(2 * ANIMATION);

      expect(visible()).toEqual(['first']);
    });

    it('updates and hides the new notification while the same one is still hiding', async () => {
      let notification!: ReturnType<typeof show>;
      const showAgain = () => {
        show('loading').hide();
        notification = show('loading');
      };
      await renderNotifier();

      await act(showAgain);
      await act(() => {
        notification.update({ title: 'done' });
      });
      await wait(2 * ANIMATION);
      expect(visible()).toEqual(['done']);

      await act(() => notification.hide());
      await wait(ANIMATION);
      await act(showAgain);
      await act(() => notification.hide());
      await wait(2 * ANIMATION);
      expect(visible()).toEqual([]);
    });
  });

  describe('notification shown when the app mounts', () => {
    it('can be controlled when it is shown from "useEffect" of a child', async () => {
      let notification!: ReturnType<typeof show>;
      const Child = () => {
        useEffect(() => {
          notification = show('on mount');
        }, []);
        return null;
      };
      await renderNotifier(<Child />);
      await wait(ANIMATION);

      expect(visible()).toEqual(['on mount']);
      expect(notification.isVisible()).toBe(true);
      expect(Notifier.isNotificationVisible()).toBe(true);

      await act(() => notification.hide());
      await wait(ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('is replaced by another one that is shown at the same time', async () => {
      const Child = () => {
        useEffect(() => {
          show('first', { duration: 3000 });
          show('second', { duration: 3000 });
        }, []);
        return null;
      };
      await renderNotifier(<Child />);
      await wait(2 * ANIMATION);

      expect(visible()).toEqual(['second']);
    });

    it('stays visible when the effect runs again', async () => {
      const onShown = jest.fn();
      const Child = () => {
        const [step, setStep] = useState(0);
        useEffect(() => {
          const notification = show('on mount', { onShown });
          setStep(1);
          return () => notification.hide();
        }, [step]);
        return null;
      };
      await renderNotifier(<Child />);
      await wait(ANIMATION_DURATION / 2);
      expect(onShown).not.toHaveBeenCalled();
      await wait(3 * ANIMATION);

      expect(onShown).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['on mount']);
      expect(Notifier.isNotificationVisible()).toBe(true);
    });
  });

  describe('calls in the same tick', () => {
    it.each(['reset', 'immediate'] as const)(
      'replaces the first notification when "queueMode" is "%s"',
      async (queueMode) => {
        await renderNotifier();

        await act(() => {
          show('first', { duration: 3000 });
          show('second', { duration: 3000, queueMode });
        });
        await wait(2 * ANIMATION);

        expect(visible()).toEqual(['second']);
      }
    );

    it('hides the notification and calls the callbacks', async () => {
      const onStartHiding = jest.fn();
      const onHidden = jest.fn();
      const hideCallback = jest.fn();
      await renderNotifier();

      await act(() =>
        show('first', { onStartHiding, onHidden }).hide(hideCallback)
      );
      await wait(ANIMATION);

      expect(visible()).toEqual([]);
      expect(onStartHiding).toHaveBeenCalledTimes(1);
      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(hideCallback).toHaveBeenCalledTimes(1);
      expect(hideCallback).toHaveBeenCalledWith({ finished: true });
    });

    it('does not hide the next notification', async () => {
      await renderNotifier();

      await act(() => {
        show('first').hide();
        show('second', { queueMode: 'standby' });
      });
      await wait(3 * ANIMATION);

      expect(visible()).toEqual(['second']);
    });

    it.each(['shakeAndResetTimer', 'ignore'] as const)(
      'keeps the notification that is shown again after "hide" (%s)',
      async (duplicateBehavior) => {
        const hideCallback = jest.fn();
        await renderNotifier();

        await act(() => {
          show('first', { duplicateBehavior }).hide(hideCallback);
          show('first', { duplicateBehavior });
        });
        await wait(3 * ANIMATION);

        expect(visible()).toEqual(['first']);
        expect(hideCallback).toHaveBeenCalledTimes(1);
        expect(hideCallback).toHaveBeenCalledWith({ finished: true });
      }
    );
  });

  describe('update', () => {
    it.each([
      { from: 0, to: 1000 },
      { from: 1000, to: 1000 },
      { from: 5000, to: 1000 },
    ])(
      'counts new "duration" from the moment of the update ($from -> $to)',
      async ({ from, to }) => {
        let notification!: ReturnType<typeof show>;
        await renderNotifier();

        await act(() => {
          notification = show('loading', { duration: from });
        });
        await wait(ANIMATION + 800);
        await act(() => {
          notification.update({ title: 'done', duration: to });
        });

        await wait(to - 100);
        expect(visible()).toEqual(['done']);
        await wait(100 + ANIMATION);
        expect(visible()).toEqual([]);
      }
    );

    it('uses new "duration" when it is updated before the notification is completely shown', async () => {
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('loading');
      });
      await wait(ANIMATION_DURATION / 2);
      await act(() => {
        notification.update({ duration: 1000 });
      });

      await wait(900);
      expect(visible()).toEqual(['loading']);
      await wait(300 + ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('stops the timer when "duration" is updated to 0', async () => {
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { duration: 1000 });
      });
      await wait(ANIMATION);
      await act(() => {
        notification.update({ duration: 0 });
      });
      await wait(3000);

      expect(visible()).toEqual(['first']);
    });

    it('does not restart the timer without "duration"', async () => {
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { duration: 1000 });
      });
      await wait(ANIMATION + 700);
      await act(() => {
        notification.update({ title: 'updated' });
      });

      await wait(100);
      expect(visible()).toEqual(['updated']);
      await wait(200 + ANIMATION);
      expect(visible()).toEqual([]);
    });

    it.each(['exitTo', 'hideAnimationConfig'])(
      'uses the default value when "%s" is updated to undefined',
      async (param) => {
        let notification!: ReturnType<typeof show>;
        await renderNotifier();

        await act(() => {
          notification = show('first', { duration: 500 });
        });
        await wait(ANIMATION);
        await act(() => {
          notification.update({ [param]: undefined });
        });
        await wait(500 + 3 * ANIMATION);

        expect(visible()).toEqual([]);
      }
    );

    it('keeps the current "duration" when it is updated to undefined', async () => {
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { duration: 500 });
      });
      await wait(ANIMATION_DURATION / 2);
      await act(() => {
        notification.update({ duration: undefined });
      });
      await wait(400);
      expect(visible()).toEqual(['first']);
      await wait(100 + 2 * ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('uses updated parameters when the component hides itself right after the update', async () => {
      const onStartHiding = jest.fn();
      const Custom = ({ title, hide }: NotifierComponentProps) => {
        useEffect(() => {
          if (title === 'done') hide();
        }, [title, hide]);
        return <TestNotification title={title} />;
      };
      await renderNotifier();

      await act(() => {
        Notifier.showNotification({ title: 'loading', Component: Custom });
      });
      await wait(ANIMATION);
      await act(() => {
        Notifier.updateNotification({ title: 'done', onStartHiding });
      });

      expect(onStartHiding).toHaveBeenCalledTimes(1);
    });

    it('hides the notification in the updated direction', async () => {
      let translateX: Animated.Value | undefined;
      const Custom = ({ animationFunctionParams }: NotifierComponentProps) => {
        translateX = animationFunctionParams.hiddenTranslateXValue;
        return <TestNotification />;
      };
      await renderNotifier();

      await act(() => {
        Notifier.showNotification({ Component: Custom, duration: 500 });
      });
      await wait(ANIMATION);
      await act(() => {
        Notifier.updateNotification({ exitTo: 'left' });
      });
      await wait(500);

      expect(translateX).toHaveProperty('_value', -400);
    });

    it('calls updated callbacks when the notification is hidden by the timer', async () => {
      const old = jest.fn();
      const onStartHiding = jest.fn();
      const onHidden = jest.fn();
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', {
          duration: 1000,
          onStartHiding: old,
          onHidden: old,
        });
      });
      await wait(ANIMATION);
      await act(() => {
        notification.update({ onStartHiding, onHidden });
      });
      await wait(1000 + ANIMATION);

      expect(visible()).toEqual([]);
      expect(old).not.toHaveBeenCalled();
      expect(onStartHiding).toHaveBeenCalledTimes(1);
      expect(onHidden).toHaveBeenCalledTimes(1);
    });
  });

  describe('broadcast', () => {
    beforeEach(async () => {
      await render(
        <>
          <NotifierRoot />
          <NotifierRoot />
        </>
      );
      await act(() => {
        Notifier.broadcast.showNotification({
          id: 'id',
          title: 'before',
          duration: 0,
          Component: TestNotification,
        });
      });
      expect(visible()).toEqual(['before', 'before']);
    });

    it('updates all instances with "updateNotification"', async () => {
      await act(() => {
        const params = { title: 'after' };
        expect(Notifier.broadcast.updateNotification(params)).toBe(true);
      });
      expect(visible()).toEqual(['after', 'after']);
    });

    it('updates all instances with "updateById"', async () => {
      await act(() => {
        const params = { title: 'after' };
        expect(Notifier.broadcast.updateById('id', params)).toBe(true);
        expect(Notifier.broadcast.updateById('other', params)).toBe(false);
      });
      expect(visible()).toEqual(['after', 'after']);
    });
  });

  describe('the same notification is shown again', () => {
    it('calls "onPress" from the latest call', async () => {
      const pressed: string[] = [];
      const showMessage = (chat: string) =>
        show('New message', { onPress: () => pressed.push(chat) });
      await renderNotifier();

      await act(() => {
        showMessage('first chat');
      });
      await wait(ANIMATION);
      await act(() => {
        showMessage('second chat');
      });
      await wait(ANIMATION);
      expect(visible()).toEqual(['New message']);

      await press();
      expect(pressed).toEqual(['second chat']);
    });

    it('uses callbacks from the latest call when the visible notification came from the queue', async () => {
      const pressed: string[] = [];
      const showMessage = (chat: string) =>
        show('New message', {
          queueMode: 'standby',
          componentProps: { onButtonPress: () => pressed.push(chat) },
        });
      await renderNotifier();

      await act(() => {
        show('first', { duration: 100 });
        showMessage('first chat');
      });
      await wait(4 * ANIMATION);
      await act(() => {
        showMessage('second chat');
      });
      expect(visible()).toEqual(['New message']);

      await fireEvent.press(screen.getByText('button'));
      expect(pressed).toEqual(['second chat']);
    });

    it('keeps "onPress" when the latest call does not have it', async () => {
      const onPress = jest.fn();
      await renderNotifier();

      await act(() => {
        show('Offline', { id: 'offline', onPress });
      });
      await wait(ANIMATION);
      await act(() => {
        show('Offline', { id: 'offline' });
      });
      await wait(ANIMATION);

      await press();
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('does not override parameters of the updated notification', async () => {
      const undo = jest.fn();
      const showSaving = () =>
        show('Saving', { componentProps: { color: 'blue' } });
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = showSaving();
      });
      await wait(ANIMATION);
      await act(() => {
        notification.update({
          title: 'Saved',
          onPress: undo,
          componentProps: { color: 'green' },
        });
      });
      await act(() => {
        showSaving();
      });

      expect(screen.getByText('Saved')).toHaveStyle({ color: 'green' });
      await press();
      expect(undo).toHaveBeenCalledTimes(1);
    });

    it('keeps "onPress" of the visible notification when IDs are set manually', async () => {
      const pressed: string[] = [];
      const showMessage = (from: string) =>
        show(`Message from ${from}`, {
          id: 'message',
          onPress: () => pressed.push(from),
        });
      await renderNotifier();

      await act(() => {
        showMessage('Alice');
      });
      await wait(ANIMATION);
      await act(() => {
        showMessage('Bob');
      });
      await wait(ANIMATION);
      expect(visible()).toEqual(['Message from Alice']);

      await press();
      expect(pressed).toEqual(['Alice']);
    });
  });

  describe('notification ID', () => {
    const getId = (componentProps: object) =>
      Notifier.showNotification({ Component: TestNotification, componentProps })
        ?.id;

    it('generates ID when it is undefined', async () => {
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { id: undefined });
      });
      await wait(ANIMATION);
      expect(notification.id).toBeTruthy();
      expect(notification.isVisible()).toBe(true);

      await act(() => notification.hide());
      await wait(ANIMATION);
      expect(visible()).toEqual([]);
    });

    it.each([
      ['JSX', true],
      ['Animated.Value', true],
      ['ref', false],
    ])(
      'does not go through the whole app when "componentProps" has %s',
      async (name, isComparable) => {
        const data = {
          get field() {
            throw new Error('should not be accessed');
          },
        };
        const Row = (_props: { data: object }) => null;
        const values: Record<string, unknown> = {};
        const Screen = () => {
          const ref = useRef<ViewInstance>(null);
          const opacity = useRef(new Animated.Value(1)).current;
          values.JSX = <Text>icon</Text>;
          values['Animated.Value'] = opacity;
          values.ref = ref;
          return (
            <View ref={ref}>
              <Animated.View style={{ opacity }} />
              <Row data={data} />
            </View>
          );
        };
        await renderNotifier(<Screen />);

        await act(() => {
          const params = { icon: values[name] };
          const ids = [getId(params), getId(params)];
          expect(new Set(ids).size).toBe(isComparable ? 1 : 2);
        });
      }
    );

    it('is the same only when the parameters are the same', async () => {
      await renderNotifier();

      await act(() => {
        const ids = [
          { icon: <Text>1</Text>, onButtonPress: () => 1 },
          { icon: <Text>2</Text>, onButtonPress: () => 1 },
          { icon: <View>1</View>, onButtonPress: () => 1 },
          { icon: <Text>1</Text>, onButtonPress: () => 2 },
          { icon: new Error('1') },
          { icon: new Error('2') },
        ].map(getId);
        expect(new Set(ids).size).toBe(ids.length);

        expect(getId({ onButtonPress: () => 1, icon: <Text>1</Text> })).toBe(
          ids[0]
        );
      });
    });

    it('does not look inside of "componentProps" when IDs are set manually', async () => {
      // for example, React element is linked with the whole app, so it is slow and can throw an error
      const icon = {
        get owner() {
          throw new Error('should not be accessed');
        },
      };
      await renderNotifier();

      await act(() => {
        show('first', { id: 'manual', componentProps: { icon } });
      });
      await wait(ANIMATION);
      await act(() => {
        show('first', { id: 'manual', componentProps: { icon } });
      });
      await wait(ANIMATION);

      expect(visible()).toEqual(['first']);
    });
  });

  describe('callbacks', () => {
    it('does not call "onShown" when the notification is hidden before it is completely shown', async () => {
      const onShown = jest.fn();
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { onShown });
      });
      await wait(ANIMATION_DURATION / 2);
      await act(() => notification.hide());
      await wait(ANIMATION);

      expect(visible()).toEqual([]);
      expect(onShown).not.toHaveBeenCalled();
    });

    it('calls "onShown" when the notification is hidden while appearing and shown again', async () => {
      const onShown = jest.fn();
      await renderNotifier();

      await act(() => {
        show('first', { onShown });
      });
      await wait(ANIMATION_DURATION / 2);
      await act(() => Notifier.hideNotification());
      await wait(ANIMATION_DURATION / 4);
      await act(() => {
        show('first', { onShown });
      });
      expect(onShown).not.toHaveBeenCalled();
      await wait(2 * ANIMATION);

      expect(visible()).toEqual(['first']);
      expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('does not call "onShown" too early when the notification is hidden and shown again right away', async () => {
      const onShown = jest.fn();
      await renderNotifier();

      await act(() => {
        show('first', { onShown });
      });
      await act(() => {
        Notifier.hideNotification();
        show('first', { onShown });
      });
      await wait(ANIMATION_DURATION / 2);
      expect(onShown).not.toHaveBeenCalled();
      await wait(ANIMATION);

      expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('calls "onShown" once when the timer was reset during the "showing" animation', async () => {
      const onShown = jest.fn();
      await renderNotifier();

      await act(() => {
        show('first', { onShown });
      });
      await wait(ANIMATION_DURATION / 2);
      await act(() => Notifier.shakeNotification(true));
      expect(onShown).not.toHaveBeenCalled();
      await wait(ANIMATION);

      expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('does not call "onShown" after "onHidden" when the timer is reset in "onHidden"', async () => {
      const onShown = jest.fn();
      await renderNotifier();

      await act(() => {
        show('first', {
          onShown,
          onHidden: () => Notifier.shakeNotification(true),
        });
      });
      await wait(ANIMATION_DURATION / 2);
      await act(() => Notifier.hideNotification());
      await wait(2 * ANIMATION);

      expect(visible()).toEqual([]);
      expect(onShown).not.toHaveBeenCalled();
    });

    it('calls "onHidden" once when the notification is hidden, shown and hidden again right away', async () => {
      const params = { id: 'id', onHidden: jest.fn() };
      await renderNotifier();

      await act(() => {
        show('first', params);
      });
      await act(() => {
        Notifier.hideNotification();
        show('first', params);
        Notifier.hideNotification();
      });
      await wait(2 * ANIMATION);

      expect(params.onHidden).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual([]);
    });

    it('can show the next notification from "onStartHiding"', async () => {
      const onStartHiding = jest.fn(() => {
        show('second');
      });
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { onStartHiding });
      });
      await wait(ANIMATION);
      await act(() => notification.hide());
      await wait(2 * ANIMATION);

      expect(onStartHiding).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['second']);
    });

    it('keeps the notification that is shown again from "onStartHiding"', async () => {
      let timesStartedHiding = 0;
      const showOffline = (): ReturnType<typeof show> =>
        show('Offline', {
          onStartHiding: () => {
            timesStartedHiding += 1;
            if (timesStartedHiding === 1) showOffline();
          },
        });
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = showOffline();
      });
      await wait(ANIMATION);
      await act(() => notification.hide());
      await wait(2 * ANIMATION);
      expect(visible()).toEqual(['Offline']);

      await act(() => notification.hide());
      await wait(2 * ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('can show the same notification again from "onHidden"', async () => {
      let timesHidden = 0;
      const showOffline = (): ReturnType<typeof show> =>
        show('Offline', {
          onHidden: () => {
            timesHidden += 1;
            if (timesHidden === 1) showOffline();
          },
        });
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = showOffline();
      });
      await wait(ANIMATION);
      await act(() => notification.hide());
      await wait(3 * ANIMATION);

      expect(timesHidden).toBe(1);
      expect(visible()).toEqual(['Offline']);
      expect(notification.isVisible()).toBe(true);
    });

    it('shows the next notification even if "onHidden" throws an error', async () => {
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', {
          onHidden: () => {
            throw new Error('Error in onHidden');
          },
        });
      });
      await wait(ANIMATION);
      await act(() => notification.hide());
      await expect(wait(ANIMATION)).rejects.toThrow('Error in onHidden');

      await act(() => {
        show('second');
      });
      await wait(ANIMATION);
      expect(visible()).toEqual(['second']);
    });
  });

  describe('interrupted animations', () => {
    it('is hidden even if the "hiding" animation was interrupted', async () => {
      const onHidden = jest.fn();
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { onHidden });
        show('second', { queueMode: 'standby' });
      });
      await wait(ANIMATION);
      await act(() => notification.hide());
      await wait(ANIMATION_DURATION / 2);
      // the notification is mounted again inside of the overlay, which stops the animation,
      // the same happens in StrictMode and when the screen is frozen
      await act(() => {
        notification.update({ useRNScreensOverlay: true });
      });
      await wait(2 * ANIMATION);

      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['second']);
    });

    it('is hidden by the timer even if the "showing" animation was interrupted', async () => {
      let notification!: ReturnType<typeof show>;
      await renderNotifier();

      await act(() => {
        notification = show('first', { duration: 500 });
      });
      await wait(ANIMATION_DURATION / 2);
      await act(() => {
        notification.update({ useRNScreensOverlay: true });
      });
      await wait(500 + 2 * ANIMATION);

      expect(visible()).toEqual([]);
    });

    it('is hidden by the timer after "Activity" becomes visible again', async () => {
      const onShown = jest.fn();
      const App = ({ mode }: { mode: 'visible' | 'hidden' }) => (
        <Activity mode={mode}>
          <NotifierRoot
            showAnimationConfig={animationConfig}
            hideAnimationConfig={animationConfig}
          />
        </Activity>
      );
      await render(<App mode="visible" />);

      await act(() => {
        show('first', { duration: 500, onShown });
        show('second', { queueMode: 'standby' });
      });
      await wait(ANIMATION);
      await screen.rerender(<App mode="hidden" />);
      expect(visible()).toEqual([]);
      await act(() => jest.advanceTimersByTime(1000));
      await screen.rerender(<App mode="visible" />);
      await wait(ANIMATION);
      expect(visible()).toEqual(['first']);

      await wait(500 + 2 * ANIMATION);
      expect(onShown).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['second']);
    });

    it('can be hidden again from the callback of interrupted "hide"', async () => {
      await renderNotifier();

      await act(() => {
        show('first');
      });
      await wait(ANIMATION);
      await act(() =>
        Notifier.hideNotification(({ finished }) => {
          if (!finished) Notifier.hideNotification();
        })
      );
      await wait(ANIMATION_DURATION / 2);
      await act(() => {
        show('first');
      });
      await wait(ANIMATION);
      expect(visible()).toEqual([]);

      await act(() => {
        show('second');
      });
      await wait(ANIMATION);
      expect(visible()).toEqual(['second']);
    });
  });
});

describe('Alert component', () => {
  it.each([
    { props: { type: 'error' }, color: '#E03737' },
    { props: { alertType: 'error' }, color: '#E03737' },
    { props: { type: 'info', alertType: 'error' }, color: '#007BFF' },
    { props: {}, color: '#00B104' },
  ] as const)('uses $color for $props', async ({ props, color }) => {
    await render(
      <NotifierComponents.Alert
        title="title"
        ViewWithOffsets={View as any}
        {...props}
      />
    );

    expect(screen.root).toHaveStyle({ backgroundColor: color });
  });
});
