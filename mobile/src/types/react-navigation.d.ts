declare module '@react-navigation/native' {
  import type { ReactElement, ReactNode } from 'react';

  export interface NavigationContainerProps {
    children?: ReactNode;
    independent?: boolean;
    linking?: unknown;
    onStateChange?: (state: unknown) => void;
    initialState?: unknown;
    theme?: unknown;
    fallback?: ReactElement | null;
  }

  export function NavigationContainer(props: NavigationContainerProps): ReactElement;
  export function useNavigation<T = unknown>(): T;
  export function useRoute<T = unknown>(): { params?: T };
  export function useFocusEffect(effect: () => void | (() => void)): void;
  export type RouteProp<
    ParamList extends Record<string, object | undefined>,
    RouteName extends keyof ParamList = keyof ParamList,
  > = {
    key: string;
    name: RouteName;
    params: ParamList[RouteName];
  };
}
