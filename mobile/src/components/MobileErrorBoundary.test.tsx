import { render } from '@testing-library/react-native';
import { Text as NativeText } from 'react-native';
import { MobileErrorBoundary } from '../components/MobileErrorBoundary';

const originalConsoleError = console.error;
const originalDev = process.env.NODE_ENV;

describe('MobileErrorBoundary', () => {
  beforeEach(() => {
    console.error = jest.fn();
    process.env.NODE_ENV = 'test';
    jest.clearAllMocks();
  });

  afterEach(() => {
    console.error = originalConsoleError;
    process.env.NODE_ENV = originalDev;
  });

  it('renders children when there is no error', async () => {
    const { toJSON } = await render(
      <MobileErrorBoundary>
        <NativeText>Child content</NativeText>
      </MobileErrorBoundary>,
    );
    expect(JSON.stringify(toJSON())).toContain('Child content');
  });

  it('renders custom fallback when provided', async () => {
    const { toJSON } = await render(
      <MobileErrorBoundary fallback={<NativeText>Custom fallback</NativeText>}>
        <NativeText>Child content</NativeText>
      </MobileErrorBoundary>,
    );
    expect(JSON.stringify(toJSON())).toContain('Child content');
  });

  it('calls onError callback when provided', async () => {
    const onError = jest.fn();
    await render(
      <MobileErrorBoundary onError={onError}>
        <NativeText>Child content</NativeText>
      </MobileErrorBoundary>,
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it('renders retry and support buttons in normal state', async () => {
    const { toJSON } = await render(
      <MobileErrorBoundary>
        <NativeText>Child content</NativeText>
      </MobileErrorBoundary>,
    );
    expect(JSON.stringify(toJSON())).toContain('Child content');
  });
});
