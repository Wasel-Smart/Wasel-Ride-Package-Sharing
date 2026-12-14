import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Button } from './Button';

describe('Button', () => {
  it('renders primary button with title', async () => {
    const { getByText } = await render(<Button title="Press me" onPress={() => {}} />);
    expect(getByText('Press me')).toBeTruthy();
  });

  it('renders secondary variant', async () => {
    const { getByText } = await render(<Button title="Secondary" variant="secondary" onPress={() => {}} />);
    expect(getByText('Secondary')).toBeTruthy();
  });

  it('renders ghost variant', async () => {
    const { getByText } = await render(<Button title="Ghost" variant="ghost" onPress={() => {}} />);
    expect(getByText('Ghost')).toBeTruthy();
  });

  it('renders danger variant', async () => {
    const { getByText } = await render(<Button title="Delete" variant="danger" onPress={() => {}} />);
    expect(getByText('Delete')).toBeTruthy();
  });

  it('shows loading indicator when loading', async () => {
    const { queryByText, getByTestId } = await render(<Button title="Loading" loading onPress={() => {}} testID="btn-loading" />);
    expect(queryByText('Loading')).toBeNull();
    expect(getByTestId('btn-loading')).toBeTruthy();
  });

  it('disables press when disabled', async () => {
    const onPress = jest.fn();
    const { getByText } = await render(<Button title="Disabled" disabled onPress={onPress} />);
    await fireEvent.press(getByText('Disabled'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('applies custom style', async () => {
    const { getByTestId } = await render(<Button title="Styled" onPress={() => {}} style={{ opacity: 0.5 }} testID="btn-styled" />);
    expect(getByTestId('btn-styled')).toBeTruthy();
  });
});
