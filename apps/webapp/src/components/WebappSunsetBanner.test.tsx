import React from 'react';
import { render, screen } from '@testing-library/react';
import { WebappSunsetBanner } from './WebappSunsetBanner';

describe('The WebappSunsetBanner component', () => {
  const message = 'The SentryGuard web dashboard is closing soon.';
  const ctaLabel = 'Download the app';

  beforeEach(() => {
    render(<WebappSunsetBanner ctaLabel={ctaLabel} message={message} />);
  });

  describe('When rendered', () => {
    it('should announce the closing as a status', () => {
      expect(screen.getByRole('status')).toHaveTextContent(message);
    });

    it('should link to the app download page', () => {
      expect(screen.getByRole('link', { name: ctaLabel })).toHaveAttribute('href', '/download');
    });
  });
});
