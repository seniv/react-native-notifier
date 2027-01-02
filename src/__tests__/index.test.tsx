import 'react-native-gesture-handler/jestSetup';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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

// Platforms are different in the type of the React root (concurrent root doesn't render synchronously),
// and in the way how dimensions of the notification are measured
describe.each([
  { platform: 'old architecture', isConcurrentRoot: false, isFabric: false },
  { platform: 'new architecture', isConcurrentRoot: true, isFabric: true },
  { platform: 'web', isConcurrentRoot: true, isFabric: false },
])('$platform', ({ isConcurrentRoot, isFabric }) => {
  const renderNotifier = (children?: ReactNode) =>
    render(
      <NotifierWrapper
        showAnimationConfig={animationConfig}
        hideAnimationConfig={animationConfig}
        swipeOutAnimationConfig={animationConfig}
        containerProps={{ testID: 'notification' }}
      >
        {children}
      </NotifierWrapper>,
      { concurrentRoot: isConcurrentRoot }
    );

  const wait = (ms: number) => {
    for (let passed = 0; passed < ms; passed += 10) {
      // there is no native side that would call "onLayout"
      screen
        .queryAllByTestId('title')
        .forEach((title) => fireEvent(title, 'layout'));
      act(() => jest.advanceTimersByTime(10));
    }
  };

  const visible = () =>
    screen.queryAllByTestId('title').map(({ children }) => children.join(''));

  const press = () => fireEvent.press(screen.getByTestId('title'));

  const changeGestureState = (state: State, oldState: State, y: number) => {
    const notification = screen.getByTestId('notification');
    fireEvent(notification, 'gestureHandlerStateChange', {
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
    it('hides the notification when "duration" is over', () => {
      const onShown = jest.fn();
      const onHidden = jest.fn();
      renderNotifier();

      act(() => {
        show('first', { duration: 1000, onShown, onHidden });
      });
      wait(ANIMATION);
      expect(onShown).toHaveBeenCalledTimes(1);

      wait(800);
      expect(visible()).toEqual(['first']);

      wait(200 + ANIMATION);
      expect(visible()).toEqual([]);
      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(Notifier.isNotificationVisible()).toBe(false);
    });

    it('shows queued notifications one by one', () => {
      renderNotifier();

      act(() => {
        show('first', { duration: 500 });
      });
      wait(ANIMATION);
      act(() => {
        show('second', { duration: 500, queueMode: 'standby' });
        show('third', { duration: 500, queueMode: 'standby' });
      });

      wait(300);
      expect(visible()).toEqual(['first']);
      wait(500);
      expect(visible()).toEqual(['second']);
      wait(500 + 2 * ANIMATION);
      expect(visible()).toEqual(['third']);
      wait(500 + 2 * ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('hides the notification by swipe', () => {
      const onHidden = jest.fn();
      renderNotifier();

      act(() => {
        show('first', { onHidden });
      });
      wait(ANIMATION);
      startDragging();
      release(-50);
      wait(ANIMATION);

      expect(visible()).toEqual([]);
      expect(onHidden).toHaveBeenCalledTimes(1);
    });

    it('does not hide the notification by press when "hideOnPress" is false', () => {
      const onPress = jest.fn();
      renderNotifier();

      act(() => {
        show('first', { hideOnPress: false, onPress });
      });
      wait(ANIMATION);
      press();
      wait(ANIMATION);

      expect(onPress).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['first']);
    });

    it('starts the timer after the "showing" animation, even if "duration" is shorter', () => {
      const events: string[] = [];
      renderNotifier();

      act(() => {
        show('first', {
          duration: ANIMATION_DURATION / 5,
          onShown: () => events.push('onShown'),
          onStartHiding: () => events.push('onStartHiding'),
        });
      });
      wait(3 * ANIMATION);

      expect(events).toEqual(['onShown', 'onStartHiding']);
      expect(visible()).toEqual([]);
    });

    it('does not mount the content again when it is updated or shown again', () => {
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
      renderNotifier();

      act(() => {
        showCustom();
      });
      wait(ANIMATION);
      act(() => {
        showCustom();
      });
      act(() => {
        Notifier.updateNotification({ title: 'updated' });
      });
      wait(ANIMATION);

      expect(onMount).toHaveBeenCalledTimes(1);
    });
  });

  describe('user holds the notification', () => {
    it('is not hidden by the timer until it is released', () => {
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { duration: 500 });
      });
      wait(ANIMATION);
      startDragging();
      wait(1000);
      act(() => {
        notification.update({ duration: 300 });
      });
      wait(1000);
      expect(visible()).toEqual(['first']);

      release(0);
      wait(300 + ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('is not hidden by the timer when dragging started before it was completely shown', () => {
      renderNotifier();

      act(() => {
        show('first', { duration: 500 });
      });
      wait(ANIMATION_DURATION / 2);
      startDragging();
      wait(1000);

      expect(visible()).toEqual(['first']);
    });

    it('calls "onStartHiding" once when it is swiped while hiding', () => {
      const onStartHiding = jest.fn();
      const onHidden = jest.fn();
      renderNotifier();

      act(() => {
        show('first', { onStartHiding, onHidden });
      });
      wait(ANIMATION);
      startDragging();
      act(() => Notifier.hideNotification());
      wait(ANIMATION_DURATION / 2);
      release(-50);
      wait(ANIMATION);

      expect(onStartHiding).toHaveBeenCalledTimes(1);
      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual([]);
    });
  });

  describe('queue', () => {
    it('shows the notification with "next" before other queued notifications', () => {
      renderNotifier();

      act(() => {
        show('first');
        show('second', { queueMode: 'standby' });
        show('third', { queueMode: 'next' });
      });
      wait(ANIMATION);
      act(() => Notifier.hideNotification());
      wait(2 * ANIMATION);

      expect(visible()).toEqual(['third']);
    });

    it('is cleared by "clearQueue"', () => {
      renderNotifier();

      act(() => {
        show('first');
        show('second', { queueMode: 'standby' });
      });
      wait(ANIMATION);
      act(() => Notifier.clearQueue());
      wait(ANIMATION);
      expect(visible()).toEqual(['first']);

      act(() => {
        show('second', { queueMode: 'standby' });
      });
      act(() => Notifier.clearQueue(true));
      wait(2 * ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('does not show the notification that was hidden while it waited in the queue', () => {
      let second!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        show('first');
        second = show('second', { queueMode: 'standby' });
        show('third', { queueMode: 'standby' });
      });
      wait(ANIMATION);
      act(() => second.hide());
      expect(visible()).toEqual(['first']);
      act(() => Notifier.hideNotification());
      wait(2 * ANIMATION);

      expect(visible()).toEqual(['third']);
    });

    it('keeps the same notification in the queue when the visible one is hidden', () => {
      let first!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        first = show('first', { id: 'first' });
        show('first', {
          id: 'first',
          queueMode: 'standby',
          duplicateBehavior: 'proceed',
        });
      });
      wait(ANIMATION);
      act(() => first.hide());
      wait(2 * ANIMATION);

      expect(visible()).toEqual(['first']);
    });

    it('updates and hides the new notification while the same one is still hiding', () => {
      let notification!: ReturnType<typeof show>;
      const showAgain = () => {
        show('loading').hide();
        notification = show('loading');
      };
      renderNotifier();

      act(showAgain);
      act(() => {
        notification.update({ title: 'done' });
      });
      wait(2 * ANIMATION);
      expect(visible()).toEqual(['done']);

      act(() => notification.hide());
      wait(ANIMATION);
      act(showAgain);
      act(() => notification.hide());
      wait(2 * ANIMATION);
      expect(visible()).toEqual([]);
    });
  });

  describe('notification shown when the app mounts', () => {
    it('can be controlled when it is shown from "useEffect" of a child', () => {
      let notification!: ReturnType<typeof show>;
      const Child = () => {
        useEffect(() => {
          notification = show('on mount');
        }, []);
        return null;
      };
      renderNotifier(<Child />);
      wait(ANIMATION);

      expect(visible()).toEqual(['on mount']);
      expect(notification.isVisible()).toBe(true);
      expect(Notifier.isNotificationVisible()).toBe(true);

      act(() => notification.hide());
      wait(ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('is replaced by another one that is shown at the same time', () => {
      const Child = () => {
        useEffect(() => {
          show('first', { duration: 3000 });
          show('second', { duration: 3000 });
        }, []);
        return null;
      };
      renderNotifier(<Child />);
      wait(2 * ANIMATION);

      expect(visible()).toEqual(['second']);
    });

    it('stays visible when the effect runs again', () => {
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
      renderNotifier(<Child />);
      wait(ANIMATION_DURATION / 2);
      expect(onShown).not.toHaveBeenCalled();
      wait(3 * ANIMATION);

      expect(onShown).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['on mount']);
      expect(Notifier.isNotificationVisible()).toBe(true);
    });
  });

  describe('calls in the same tick', () => {
    it.each(['reset', 'immediate'] as const)(
      'replaces the first notification when "queueMode" is "%s"',
      (queueMode) => {
        renderNotifier();

        act(() => {
          show('first', { duration: 3000 });
          show('second', { duration: 3000, queueMode });
        });
        wait(2 * ANIMATION);

        expect(visible()).toEqual(['second']);
      }
    );

    it('hides the notification and calls the callbacks', () => {
      const onStartHiding = jest.fn();
      const onHidden = jest.fn();
      const hideCallback = jest.fn();
      renderNotifier();

      act(() => show('first', { onStartHiding, onHidden }).hide(hideCallback));
      wait(ANIMATION);

      expect(visible()).toEqual([]);
      expect(onStartHiding).toHaveBeenCalledTimes(1);
      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(hideCallback).toHaveBeenCalledTimes(1);
      expect(hideCallback).toHaveBeenCalledWith({ finished: true });
    });

    it('does not hide the next notification', () => {
      renderNotifier();

      act(() => {
        show('first').hide();
        show('second', { queueMode: 'standby' });
      });
      wait(3 * ANIMATION);

      expect(visible()).toEqual(['second']);
    });

    it.each(['shakeAndResetTimer', 'ignore'] as const)(
      'keeps the notification that is shown again after "hide" (%s)',
      (duplicateBehavior) => {
        const hideCallback = jest.fn();
        renderNotifier();

        act(() => {
          show('first', { duplicateBehavior }).hide(hideCallback);
          show('first', { duplicateBehavior });
        });
        wait(3 * ANIMATION);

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
      ({ from, to }) => {
        let notification!: ReturnType<typeof show>;
        renderNotifier();

        act(() => {
          notification = show('loading', { duration: from });
        });
        wait(ANIMATION + 800);
        act(() => {
          notification.update({ title: 'done', duration: to });
        });

        wait(to - 100);
        expect(visible()).toEqual(['done']);
        wait(100 + ANIMATION);
        expect(visible()).toEqual([]);
      }
    );

    it('uses new "duration" when it is updated before the notification is completely shown', () => {
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('loading');
      });
      wait(ANIMATION_DURATION / 2);
      act(() => {
        notification.update({ duration: 1000 });
      });

      wait(900);
      expect(visible()).toEqual(['loading']);
      wait(300 + ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('stops the timer when "duration" is updated to 0', () => {
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { duration: 1000 });
      });
      wait(ANIMATION);
      act(() => {
        notification.update({ duration: 0 });
      });
      wait(3000);

      expect(visible()).toEqual(['first']);
    });

    it('does not restart the timer without "duration"', () => {
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { duration: 1000 });
      });
      wait(ANIMATION + 700);
      act(() => {
        notification.update({ title: 'updated' });
      });

      wait(100);
      expect(visible()).toEqual(['updated']);
      wait(200 + ANIMATION);
      expect(visible()).toEqual([]);
    });

    it.each(['exitTo', 'hideAnimationConfig'])(
      'uses the default value when "%s" is updated to undefined',
      (param) => {
        let notification!: ReturnType<typeof show>;
        renderNotifier();

        act(() => {
          notification = show('first', { duration: 500 });
        });
        wait(ANIMATION);
        act(() => {
          notification.update({ [param]: undefined });
        });
        wait(500 + 3 * ANIMATION);

        expect(visible()).toEqual([]);
      }
    );

    it('keeps the current "duration" when it is updated to undefined', () => {
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { duration: 500 });
      });
      wait(ANIMATION_DURATION / 2);
      act(() => {
        notification.update({ duration: undefined });
      });
      wait(400);
      expect(visible()).toEqual(['first']);
      wait(100 + 2 * ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('uses updated parameters when the component hides itself right after the update', () => {
      const onStartHiding = jest.fn();
      const Custom = ({ title, hide }: NotifierComponentProps) => {
        useEffect(() => {
          if (title === 'done') hide();
        }, [title, hide]);
        return <TestNotification title={title} />;
      };
      renderNotifier();

      act(() => {
        Notifier.showNotification({ title: 'loading', Component: Custom });
      });
      wait(ANIMATION);
      act(() => {
        Notifier.updateNotification({ title: 'done', onStartHiding });
      });

      expect(onStartHiding).toHaveBeenCalledTimes(1);
    });

    it('hides the notification in the updated direction', () => {
      let translateX: Animated.Value | undefined;
      const Custom = ({ animationFunctionParams }: NotifierComponentProps) => {
        translateX = animationFunctionParams.hiddenTranslateXValue;
        return <TestNotification />;
      };
      renderNotifier();

      act(() => {
        Notifier.showNotification({ Component: Custom, duration: 500 });
      });
      wait(ANIMATION);
      act(() => {
        Notifier.updateNotification({ exitTo: 'left' });
      });
      wait(500);

      expect(translateX).toHaveProperty('_value', -400);
    });

    it('calls updated callbacks when the notification is hidden by the timer', () => {
      const old = jest.fn();
      const onStartHiding = jest.fn();
      const onHidden = jest.fn();
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', {
          duration: 1000,
          onStartHiding: old,
          onHidden: old,
        });
      });
      wait(ANIMATION);
      act(() => {
        notification.update({ onStartHiding, onHidden });
      });
      wait(1000 + ANIMATION);

      expect(visible()).toEqual([]);
      expect(old).not.toHaveBeenCalled();
      expect(onStartHiding).toHaveBeenCalledTimes(1);
      expect(onHidden).toHaveBeenCalledTimes(1);
    });
  });

  describe('broadcast', () => {
    beforeEach(() => {
      render(
        <>
          <NotifierRoot />
          <NotifierRoot />
        </>,
        { concurrentRoot: isConcurrentRoot }
      );
      act(() => {
        Notifier.broadcast.showNotification({
          id: 'id',
          title: 'before',
          duration: 0,
          Component: TestNotification,
        });
      });
      expect(visible()).toEqual(['before', 'before']);
    });

    it('updates all instances with "updateNotification"', () => {
      act(() => {
        const params = { title: 'after' };
        expect(Notifier.broadcast.updateNotification(params)).toBe(true);
      });
      expect(visible()).toEqual(['after', 'after']);
    });

    it('updates all instances with "updateById"', () => {
      act(() => {
        const params = { title: 'after' };
        expect(Notifier.broadcast.updateById('id', params)).toBe(true);
        expect(Notifier.broadcast.updateById('other', params)).toBe(false);
      });
      expect(visible()).toEqual(['after', 'after']);
    });
  });

  describe('the same notification is shown again', () => {
    it('calls "onPress" from the latest call', () => {
      const pressed: string[] = [];
      const showMessage = (chat: string) =>
        show('New message', { onPress: () => pressed.push(chat) });
      renderNotifier();

      act(() => {
        showMessage('first chat');
      });
      wait(ANIMATION);
      act(() => {
        showMessage('second chat');
      });
      wait(ANIMATION);
      expect(visible()).toEqual(['New message']);

      press();
      expect(pressed).toEqual(['second chat']);
    });

    it('uses callbacks from the latest call when the visible notification came from the queue', () => {
      const pressed: string[] = [];
      const showMessage = (chat: string) =>
        show('New message', {
          queueMode: 'standby',
          componentProps: { onButtonPress: () => pressed.push(chat) },
        });
      renderNotifier();

      act(() => {
        show('first', { duration: 100 });
        showMessage('first chat');
      });
      wait(4 * ANIMATION);
      act(() => {
        showMessage('second chat');
      });
      expect(visible()).toEqual(['New message']);

      fireEvent.press(screen.getByText('button'));
      expect(pressed).toEqual(['second chat']);
    });

    it('keeps "onPress" when the latest call does not have it', () => {
      const onPress = jest.fn();
      renderNotifier();

      act(() => {
        show('Offline', { id: 'offline', onPress });
      });
      wait(ANIMATION);
      act(() => {
        show('Offline', { id: 'offline' });
      });
      wait(ANIMATION);

      press();
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('does not override parameters of the updated notification', () => {
      const undo = jest.fn();
      const showSaving = () =>
        show('Saving', { componentProps: { color: 'blue' } });
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = showSaving();
      });
      wait(ANIMATION);
      act(() => {
        notification.update({
          title: 'Saved',
          onPress: undo,
          componentProps: { color: 'green' },
        });
      });
      act(() => {
        showSaving();
      });

      expect(screen.getByText('Saved')).toHaveStyle({ color: 'green' });
      press();
      expect(undo).toHaveBeenCalledTimes(1);
    });

    it('keeps "onPress" of the visible notification when IDs are set manually', () => {
      const pressed: string[] = [];
      const showMessage = (from: string) =>
        show(`Message from ${from}`, {
          id: 'message',
          onPress: () => pressed.push(from),
        });
      renderNotifier();

      act(() => {
        showMessage('Alice');
      });
      wait(ANIMATION);
      act(() => {
        showMessage('Bob');
      });
      wait(ANIMATION);
      expect(visible()).toEqual(['Message from Alice']);

      press();
      expect(pressed).toEqual(['Alice']);
    });
  });

  describe('notification ID', () => {
    const getId = (componentProps: object) =>
      Notifier.showNotification({ Component: TestNotification, componentProps })
        ?.id;

    it('generates ID when it is undefined', () => {
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { id: undefined });
      });
      wait(ANIMATION);
      expect(notification.id).toBeTruthy();
      expect(notification.isVisible()).toBe(true);

      act(() => notification.hide());
      wait(ANIMATION);
      expect(visible()).toEqual([]);
    });

    it.each([
      ['JSX', true],
      ['Animated.Value', true],
      ['ref', false],
    ])(
      'does not go through the whole app when "componentProps" has %s',
      (name, isComparable) => {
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
        renderNotifier(<Screen />);

        act(() => {
          const params = { icon: values[name] };
          const ids = [getId(params), getId(params)];
          expect(new Set(ids).size).toBe(isComparable ? 1 : 2);
        });
      }
    );

    it('is the same only when the parameters are the same', () => {
      renderNotifier();

      act(() => {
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

    it('does not look inside of "componentProps" when IDs are set manually', () => {
      // for example, React element is linked with the whole app, so it is slow and can throw an error
      const icon = {
        get owner() {
          throw new Error('should not be accessed');
        },
      };
      renderNotifier();

      act(() => {
        show('first', { id: 'manual', componentProps: { icon } });
      });
      wait(ANIMATION);
      act(() => {
        show('first', { id: 'manual', componentProps: { icon } });
      });
      wait(ANIMATION);

      expect(visible()).toEqual(['first']);
    });
  });

  describe('callbacks', () => {
    it('does not call "onShown" when the notification is hidden before it is completely shown', () => {
      const onShown = jest.fn();
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { onShown });
      });
      wait(ANIMATION_DURATION / 2);
      act(() => notification.hide());
      wait(ANIMATION);

      expect(visible()).toEqual([]);
      expect(onShown).not.toHaveBeenCalled();
    });

    it('calls "onShown" when the notification is hidden while appearing and shown again', () => {
      const onShown = jest.fn();
      renderNotifier();

      act(() => {
        show('first', { onShown });
      });
      wait(ANIMATION_DURATION / 2);
      act(() => Notifier.hideNotification());
      wait(ANIMATION_DURATION / 4);
      act(() => {
        show('first', { onShown });
      });
      expect(onShown).not.toHaveBeenCalled();
      wait(2 * ANIMATION);

      expect(visible()).toEqual(['first']);
      expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('does not call "onShown" too early when the notification is hidden and shown again right away', () => {
      const onShown = jest.fn();
      renderNotifier();

      act(() => {
        show('first', { onShown });
      });
      act(() => {
        Notifier.hideNotification();
        show('first', { onShown });
      });
      wait(ANIMATION_DURATION / 2);
      expect(onShown).not.toHaveBeenCalled();
      wait(ANIMATION);

      expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('calls "onShown" once when the timer was reset during the "showing" animation', () => {
      const onShown = jest.fn();
      renderNotifier();

      act(() => {
        show('first', { onShown });
      });
      wait(ANIMATION_DURATION / 2);
      act(() => Notifier.shakeNotification(true));
      expect(onShown).not.toHaveBeenCalled();
      wait(ANIMATION);

      expect(onShown).toHaveBeenCalledTimes(1);
    });

    it('does not call "onShown" after "onHidden" when the timer is reset in "onHidden"', () => {
      const onShown = jest.fn();
      renderNotifier();

      act(() => {
        show('first', {
          onShown,
          onHidden: () => Notifier.shakeNotification(true),
        });
      });
      wait(ANIMATION_DURATION / 2);
      act(() => Notifier.hideNotification());
      wait(2 * ANIMATION);

      expect(visible()).toEqual([]);
      expect(onShown).not.toHaveBeenCalled();
    });

    it('calls "onHidden" once when the notification is hidden, shown and hidden again right away', () => {
      const params = { id: 'id', onHidden: jest.fn() };
      renderNotifier();

      act(() => {
        show('first', params);
      });
      act(() => {
        Notifier.hideNotification();
        show('first', params);
        Notifier.hideNotification();
      });
      wait(2 * ANIMATION);

      expect(params.onHidden).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual([]);
    });

    it('can show the next notification from "onStartHiding"', () => {
      const onStartHiding = jest.fn(() => {
        show('second');
      });
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { onStartHiding });
      });
      wait(ANIMATION);
      act(() => notification.hide());
      wait(2 * ANIMATION);

      expect(onStartHiding).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['second']);
    });

    it('keeps the notification that is shown again from "onStartHiding"', () => {
      let timesStartedHiding = 0;
      const showOffline = (): ReturnType<typeof show> =>
        show('Offline', {
          onStartHiding: () => {
            timesStartedHiding += 1;
            if (timesStartedHiding === 1) showOffline();
          },
        });
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = showOffline();
      });
      wait(ANIMATION);
      act(() => notification.hide());
      wait(2 * ANIMATION);
      expect(visible()).toEqual(['Offline']);

      act(() => notification.hide());
      wait(2 * ANIMATION);
      expect(visible()).toEqual([]);
    });

    it('can show the same notification again from "onHidden"', () => {
      let timesHidden = 0;
      const showOffline = (): ReturnType<typeof show> =>
        show('Offline', {
          onHidden: () => {
            timesHidden += 1;
            if (timesHidden === 1) showOffline();
          },
        });
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = showOffline();
      });
      wait(ANIMATION);
      act(() => notification.hide());
      wait(3 * ANIMATION);

      expect(timesHidden).toBe(1);
      expect(visible()).toEqual(['Offline']);
      expect(notification.isVisible()).toBe(true);
    });

    it('shows the next notification even if "onHidden" throws an error', () => {
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', {
          onHidden: () => {
            throw new Error('Error in onHidden');
          },
        });
      });
      wait(ANIMATION);
      act(() => notification.hide());
      expect(() => wait(ANIMATION)).toThrow('Error in onHidden');

      act(() => {
        show('second');
      });
      wait(ANIMATION);
      expect(visible()).toEqual(['second']);
    });
  });

  describe('interrupted animations', () => {
    it('is hidden even if the "hiding" animation was interrupted', () => {
      const onHidden = jest.fn();
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { onHidden });
        show('second', { queueMode: 'standby' });
      });
      wait(ANIMATION);
      act(() => notification.hide());
      wait(ANIMATION_DURATION / 2);
      // the notification is mounted again inside of the overlay, which stops the animation,
      // the same happens in StrictMode and when the screen is frozen
      act(() => {
        notification.update({ useRNScreensOverlay: true });
      });
      wait(2 * ANIMATION);

      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(visible()).toEqual(['second']);
    });

    it('is hidden by the timer even if the "showing" animation was interrupted', () => {
      let notification!: ReturnType<typeof show>;
      renderNotifier();

      act(() => {
        notification = show('first', { duration: 500 });
      });
      wait(ANIMATION_DURATION / 2);
      act(() => {
        notification.update({ useRNScreensOverlay: true });
      });
      wait(500 + 2 * ANIMATION);

      expect(visible()).toEqual([]);
    });

    it('can be hidden again from the callback of interrupted "hide"', () => {
      renderNotifier();

      act(() => {
        show('first');
      });
      wait(ANIMATION);
      act(() =>
        Notifier.hideNotification(({ finished }) => {
          if (!finished) Notifier.hideNotification();
        })
      );
      wait(ANIMATION_DURATION / 2);
      act(() => {
        show('first');
      });
      wait(ANIMATION);
      expect(visible()).toEqual([]);

      act(() => {
        show('second');
      });
      wait(ANIMATION);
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
  ] as const)('uses $color for $props', ({ props, color }) => {
    render(
      <NotifierComponents.Alert
        title="title"
        ViewWithOffsets={View as any}
        {...props}
      />
    );

    expect(screen.root).toHaveStyle({ backgroundColor: color });
  });
});
