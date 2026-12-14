import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Button } from '../components/Button';

describe('Button', () => {
    it('renders correctly with default props', async () => {
        const { getByText } = await render(<Button title="Press Me" onPress={() => { }} />);
        expect(getByText('Press Me')).toBeTruthy();
    });

    it('calls onPress when pressed', async () => {
        const mockOnPress = jest.fn();
        const { getByText } = await render(<Button title="Tap Me" onPress={mockOnPress} />);
        await fireEvent.press(getByText('Tap Me'));
        expect(mockOnPress).toHaveBeenCalledTimes(1);
    });

    it('renders with a different variant', async () => {
        const { getByTestId } = await render(<Button title="Secondary" onPress={() => { }} variant="secondary" testID="secondary-button" />);
        expect(getByTestId('secondary-button')).toBeTruthy();
    });

    it('is disabled when disabled prop is true', async () => {
        const mockOnPress = jest.fn();
        const { getByText } = await render(<Button title="Disabled" onPress={mockOnPress} disabled />);
        await fireEvent.press(getByText('Disabled'));
        expect(mockOnPress).not.toHaveBeenCalled();
    });
});