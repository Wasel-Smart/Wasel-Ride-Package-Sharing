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
  export type RouteProp<ParamList, RouteName extends keyof ParamList> = {
    key: string;
    name: RouteName;
    params: ParamList[RouteName];
  };
}
