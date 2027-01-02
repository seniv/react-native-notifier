import { StatusBar } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { NotifierWrapper } from 'react-native-notifier';
import { notifierRef } from './constants';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { HomeTabScreen } from './screens/HomeTabScreen';
import { CustomAnimationsTabScreen } from './screens/CustomAnimationsTabScreen';
import { ModalsTabScreen } from './screens/ModalsTabScreen';
import { ModalScreen } from './screens/ModalScreen';
import { useAppStore } from './store';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PositionsTabScreen } from './screens/PositionsTabScreen';
import { ComponentsTabScreen } from './screens/ComponentsTabScreen';
import { ToastComponentScreen } from './screens/componentScreens/ToastComponentScreen';
import { NotificationComponentScreen } from './screens/componentScreens/NotificationComponentScreen';
import { AlertComponentScreen } from './screens/componentScreens/AlertComponentScreen';
import { SimpleToastComponentScreen } from './screens/componentScreens/SimpleToastComponentScreen';

const Stack = createNativeStackNavigator();
const BottomTab = createBottomTabNavigator();

const TabsNavigator = () => {
  return (
    <BottomTab.Navigator>
      <BottomTab.Screen
        name="HomeTab"
        options={{ title: 'Home' }}
        component={HomeTabScreen}
      />
      <BottomTab.Screen
        name="ComponentsTab"
        options={{ title: 'Components' }}
        component={ComponentsTabScreen}
      />
      <BottomTab.Screen
        name="CustomAnimationsTab"
        options={{ title: 'Animations' }}
        component={CustomAnimationsTabScreen}
      />
      <BottomTab.Screen
        name="PositionsTab"
        options={{ title: 'Positions' }}
        component={PositionsTabScreen}
      />
      <BottomTab.Screen
        name="ModalsTab"
        options={{ title: 'Modals' }}
        component={ModalsTabScreen}
      />
    </BottomTab.Navigator>
  );
};

const StackNavigator = () => {
  return (
    <Stack.Navigator initialRouteName="Tabs">
      <Stack.Screen
        name="Tabs"
        component={TabsNavigator}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Modal"
        options={{ presentation: 'modal' }}
        component={ModalScreen}
      />
      <Stack.Screen
        name="ToastComponent"
        component={ToastComponentScreen}
        options={{ title: 'Toast', headerBackTitle: 'Components' }}
      />
      <Stack.Screen
        name="NotificationComponent"
        component={NotificationComponentScreen}
        options={{ title: 'Notification', headerBackTitle: 'Components' }}
      />
      <Stack.Screen
        name="AlertComponent"
        component={AlertComponentScreen}
        options={{ title: 'Alert', headerBackTitle: 'Components' }}
      />
      <Stack.Screen
        name="SimpleToastComponent"
        component={SimpleToastComponentScreen}
        options={{ title: 'SimpleToast', headerBackTitle: 'Components' }}
      />
    </Stack.Navigator>
  );
};

export default function App() {
  const statusBar = useAppStore((state) => state.statusBar);
  const useRNScreensOverlay = useAppStore((state) => state.useRNScreensOverlay);

  return (
    <GestureHandlerRootView>
      <StatusBar hidden={!statusBar} barStyle="dark-content" />
      <SafeAreaProvider>
        <NotifierWrapper
          ref={notifierRef}
          useRNScreensOverlay={useRNScreensOverlay}
        >
          <NavigationContainer>
            <StackNavigator />
          </NavigationContainer>
        </NotifierWrapper>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
