import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Plus } from '@primeicons/angular/plus';
import { ButtonDirective } from 'primeng/button';
import { TreeTable, TreeTableToggler } from 'primeng/treetable';
import { AnkiDecks } from '../../core/anki/anki-decks';
import {
  ANKI_CONNECT_VERSION,
  type AnkiConnectResponse,
  ankiErrorMessage,
  ankiResource,
} from '../../core/anki/anki-connect';
import { valueOf } from '../../core/resource';

interface DeckStats {
  new_count: number;
  learn_count: number;
  review_count: number;
}

/** Anki's deck tree with each deck's new / learning / due counts. */
@Component({
  selector: 'app-decks',
  imports: [ButtonDirective, RouterLink, Plus, TreeTable, TreeTableToggler],
  templateUrl: './decks.html',
})
export class Decks {
  protected readonly decks = inject(AnkiDecks);

  // One getDeckStats per deck, batched through `multi`: AnkiConnect fails the whole call if any
  // deck has no node in Anki's due tree (e.g. an empty "Default" deck, which Anki hides), so each
  // deck has to succeed or fail on its own. Results come back in request order.
  private readonly stats = ankiResource<AnkiConnectResponse<Record<string, DeckStats>>[]>(() => {
    const decks = this.decks.decks();
    return decks.length
      ? {
          action: 'multi',
          params: {
            actions: decks.map((deck) => ({
              action: 'getDeckStats',
              version: ANKI_CONNECT_VERSION,
              params: { decks: [deck] },
            })),
          },
        }
      : undefined;
  });

  protected readonly isLoading = computed(() => this.decks.isLoading() || this.stats.isLoading());

  protected readonly error = computed(
    () => this.decks.error() ?? ankiErrorMessage(this.stats.error()),
  );

  private readonly statsByDeck = computed(() => {
    const decks = this.decks.decks();
    return new Map(
      (valueOf(this.stats) ?? []).flatMap((response, i) => {
        const entry = response.result && Object.values(response.result)[0];
        return entry ? [[decks[i], entry] as const] : [];
      }),
    );
  });

  protected countsFor(deck: string): { new: number; learn: number; due: number } {
    const stats = this.statsByDeck().get(deck);
    return {
      new: stats?.new_count ?? 0,
      learn: stats?.learn_count ?? 0,
      due: stats?.review_count ?? 0,
    };
  }
}
