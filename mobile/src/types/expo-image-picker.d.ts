declare module 'expo-image-picker' {
  export const MediaTypeOptions: { Images: any; Videos: any; All: any };
  export function requestMediaLibraryPermissionsAsync(): Promise<{ granted: boolean }>;
  export function launchImageLibraryAsync(options: {
    mediaTypes?: any;
    allowsEditing?: boolean;
    aspect?: [number, number];
    quality?: number;
    base64?: boolean;
  }): Promise<{ canceled: boolean; assets: Array<{ uri?: string; fileName?: string | null }> }>;
}
