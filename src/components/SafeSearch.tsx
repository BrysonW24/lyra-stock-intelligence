'use client';

import { Component } from 'react';
import { TickerQuickSearch } from '@/components/TickerQuickSearch';

/**
 * The ticker search in the bar over a system message. An error screen draws this bar, and an error screen must not be
 * able to crash itself: if the search fails, the bar says "Lyra" in its place and the message under it stands.
 */
export class SafeSearch extends Component<object, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <span className="text-body font-bold text-ink">Lyra</span> : <TickerQuickSearch daily />;
  }
}
