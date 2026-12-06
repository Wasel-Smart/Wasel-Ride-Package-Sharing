declare module 'react-native' {
  import * as React from 'react';
  
  export const StatusBar: any;
  export const StyleSheet: any;
  export const Text: any;
  export const View: any;
  export const ScrollView: any;
  export const TextInput: any;
  export const Image: any;
  export const Pressable: any;
  export const TouchableOpacity: any;
  export const ActivityIndicator: any;
  export const FlatList: any;
  export const KeyboardAvoidingView: any;
  export const Keyboard: any;
  export const Platform: any;
  export const Alert: any;
  export type AppStateStatus = 'active' | 'background' | 'inactive' | 'unknown' | 'extension';
  export const AppState: {
    currentState: AppStateStatus;
    addEventListener: (
      eventName: 'change',
      listener: (nextState: AppStateStatus) => void,
    ) => { remove: () => void };
  };
  export const Animated: any;
  export const Linking: any;
  export const PermissionsAndroid: any;
  export const I18nManager: any;
  export const PixelRatio: any;
  export const useWindowDimensions: any;
  export const NativeModules: any;
  export const Dimensions: any;
  export const requireNativeComponent: any;
  export const UIManager: any;
  export const findNodeHandle: any;
  export const createRef: any;
  export const useCallback: any;
  export const useEffect: any;
  export const useState: any;
  export const useMemo: any;
  export const useRef: any;
  export const useContext: any;
  export const useReducer: any;
  export const useLayoutEffect: any;
  export const useImperativeHandle: any;
  export const useDebugValue: any;
  export const forwardRef: any;
  export const memo: any;
  export const lazy: any;
  export const Suspense: any;
  export const ErrorBoundary: any;
  export const Component: any;
  export const PureComponent: any;
  export const Switch: any;
  export const Easing: any;
  export const Modal: any;
  export const AccessibilityInfo: any;
  export const InteractionManager: any;
  export type ScaledSize = { width: number; height: number; scale: number; fontScale: number };

  export type StyleProp<T> = any;
  export type ViewStyle = any;
  export type TextStyle = any;
  export type GestureResponderEvent = any;
  export type FlatList<T> = any;
  export type ScrollView = any;
  export type SwitchProps = any;
  export type TextInput = any;
  export type TextInputProps = any;
}

declare module 'react-native-safe-area-context' {
  export const SafeAreaProvider: any;
  export const SafeAreaView: any;
  export function useSafeAreaInsets(): { top: number; right: number; bottom: number; left: number };
}

declare module 'expo-notifications' {
  export const setNotificationHandler: any;
  export const getPermissionsAsync: any;
  export const requestPermissionsAsync: any;
  export const getExpoPushTokenAsync: any;
  export const setNotificationChannelAsync: any;
  export const AndroidImportance: any;
  export const addPushTokenListener: any;
  export const addNotificationReceivedListener: any;
  export const addNotificationResponseReceivedListener: any;
  export const scheduleNotificationAsync: any;
  export const cancelAllScheduledNotificationsAsync: any;
  export const setBadgeCountAsync: any;
  export namespace Notifications {
    export type Notification = any;
    export type NotificationResponse = any;
  }
}

declare module 'react-native-mmkv' {
  export const MMKV: any;
}

declare module 'react-native-permissions' {
  export const request: any;
  export const PERMISSIONS: any;
  export const RESULTS: any;
}

declare module '@testing-library/react-native' {
  export const render: any;
  export const fireEvent: any;
  export function act<T = void>(callback: () => T | Promise<T>): Promise<void>;
  export function waitFor<T>(
    expectation: () => T | Promise<T>,
    options?: { timeout?: number; interval?: number },
  ): Promise<T>;
  export function renderHook<Result, Props = unknown>(
    callback: (props: Props) => Result,
    options?: { initialProps?: Props; wrapper?: any },
  ): { result: { current: Result }; rerender: (props?: Props) => void; unmount: () => void };
}

declare const __DEV__: boolean;
