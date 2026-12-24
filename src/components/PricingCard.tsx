// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View } from 'react-native';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Clock } from '@/components/icons';
import { Card, Text } from '@/components/ui';
import { hsl } from '@/lib/theme';
import { formatCurrency, formatFlatPrice, formatNumber, formatUnitPrice } from '@/lib/format';
import {
  formatTaxRatePercent,
  priceForDisplay,
  resolveTaxBasis,
  type PriceDisplay,
  type TaxBasis,
} from '@/lib/price-display';
import { localTimeText } from '@/lib/local-time-text';
import { isTimeRestriction, restrictionLabel } from '@/lib/restrictions';
import type { PriceParts, PricingInfo } from '@/features/charge';

type Part = 'charging' | 'energy' | 'time' | 'session' | 'idle' | 'reservation';

interface PriceRow {
  part: Part;
  value: string;
  /** When the part is due, for the parts a driver may not expect. */
  hint: string | null;
}

interface PriceFormat {
  currency: string;
  basis: TaxBasis;
  priceDisplay: PriceDisplay;
}

const amountOf = (value: string | null | undefined): number => Number(value ?? 0);

/**
 * The parts of a tariff above 0, each with its unit, in the driver's price
 * display. An older server does not say when the idle fee starts, so nothing
 * is claimed about it.
 */
function priceRows(
  prices: PriceParts,
  format: PriceFormat,
  idleGraceMinutes: number | undefined,
  t: TFunction,
): PriceRow[] {
  const rate = amountOf(prices.taxRate);
  const shown = (price: number): number =>
    priceForDisplay(price, rate, format.priceDisplay, format.basis);
  const per = (price: number, unit: string): string =>
    `${formatUnitPrice(shown(price), format.currency)}/${unit}`;
  const minute = t('charge.unitMin');
  const time = amountOf(prices.pricePerMinute);
  const idleHint =
    idleGraceMinutes == null
      ? null
      : [
          idleGraceMinutes > 0
            ? t('charge.price.idleAfter', { count: idleGraceMinutes })
            : t('charge.price.idleAtOnce'),
          // Both run for the same minutes, so the driver reads it before parking on.
          ...(time > 0 ? [t('charge.price.idleAndTime')] : []),
        ].join(' ');
  const rows: [Part, number, (price: number) => string, string | null][] = [
    ['energy', amountOf(prices.pricePerKwh), (p) => per(p, 'kWh'), null],
    ['time', time, (p) => per(p, minute), null],
    [
      'session',
      amountOf(prices.pricePerSession),
      // A flat amount, shown rounded to the cent as it is billed.
      (p) => formatFlatPrice(shown(p), format.currency),
      t('charge.price.sessionHint'),
    ],
    ['idle', amountOf(prices.idleFeePricePerMinute), (p) => per(p, minute), idleHint],
    [
      'reservation',
      amountOf(prices.reservationFeePerMinute),
      (p) => per(p, minute),
      t('charge.price.reservationHint'),
    ],
  ];
  const priced = rows
    .filter(([, amount]) => amount > 0)
    .map(([part, amount, write, hint]): PriceRow => ({ part, value: write(amount), hint }));
  // Only fees around the charging: say that the charging itself costs nothing.
  return priced.length > 0 && priced.every((r) => r.part === 'idle' || r.part === 'reservation')
    ? [{ part: 'charging', value: t('charge.pricingFree'), hint: null }, ...priced]
    : priced;
}

function taxNote(taxRate: string | null, priceDisplay: PriceDisplay, t: TFunction): string | null {
  const rate = amountOf(taxRate);
  return rate > 0
    ? t(priceDisplay === 'gross' ? 'charge.taxIncluded' : 'charge.taxExcluded', {
        rate: formatTaxRatePercent(rate),
      })
    : null;
}

function Note({ text, testID }: { text: string | null; testID?: string }): React.ReactNode {
  if (text == null) return null;
  return (
    <Text testID={testID} className="text-xs text-muted-foreground">
      {text}
    </Text>
  );
}

function Condition({ label }: { label: string | null }): React.ReactNode {
  if (label == null) return null;
  return (
    <View className="flex-row items-center gap-1">
      <Clock size={12} color={hsl('mutedForeground')} />
      <Text className="flex-1 text-xs text-muted-foreground">{label}</Text>
    </View>
  );
}

function PriceTable({ rows }: { rows: PriceRow[] }): React.JSX.Element {
  const { t } = useTranslation();
  if (rows.length === 0) {
    return (
      <Text weight="medium" className="text-sm">
        {t('charge.pricingFree')}
      </Text>
    );
  }
  return (
    <View className="gap-1.5">
      {rows.map((row) => (
        <View key={row.part} accessible>
          {/* The price goes below its name when both do not fit (a large font). */}
          <View className="flex-row flex-wrap justify-between gap-x-3">
            <Text className="text-sm">{t(`charge.price.${row.part}`)}</Text>
            <Text
              testID={`price-${row.part}`}
              weight="semibold"
              tabular
              className="ml-auto text-sm"
            >
              {row.value}
            </Text>
          </View>
          {row.hint != null ? (
            <Text className="pr-16 text-xs text-muted-foreground">{row.hint}</Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/**
 * Everything a driver can be charged at a charger, on the screen where they
 * decide: every part the tariff has, by name, the prices of other times, tax
 * and the hold. The same parts, order and words as PricingDisplay in the
 * driver portal. The prices come from the API, from the resolver that bills
 * the session; the app only shows them with or without tax as the driver chose.
 */
export function PricingCard({
  pricing,
  priceDisplay,
  showReservationFee = false,
  holdCents = null,
}: {
  pricing: PricingInfo;
  priceDisplay: PriceDisplay;
  /** Only where the driver can reserve. */
  showReservationFee?: boolean;
  /** Names the hold of the start; left out where nothing is started or held. */
  holdCents?: number | null;
}): React.JSX.Element {
  const { t } = useTranslation();
  const format: PriceFormat = {
    currency: pricing.currency,
    basis: resolveTaxBasis(pricing.taxBasis),
    priceDisplay,
  };

  if (pricing.isFreeVend === true) {
    return (
      <Card testID="pricing" className="items-center gap-1">
        <Text weight="semibold" className="text-base text-success">
          {t('charge.freeVendTitle')}
        </Text>
        <Note text={t('charge.freeVendBody')} />
      </Card>
    );
  }

  const kinds = pricing.byChargingKind ?? [];
  const others = pricing.otherPrices ?? [];
  const shownPrices = (prices: PriceParts): PriceParts =>
    showReservationFee ? prices : { ...prices, reservationFeePerMinute: null };
  const blocks =
    kinds.length > 1
      ? kinds.map((kind) => ({
          key: kind.chargingKind as string,
          title: t(kind.chargingKind === 'ac' ? 'charge.chargingKindAc' : 'charge.chargingKindDc'),
          prices: kind as PriceParts,
          restrictions: kind.restrictions,
          current:
            kind.maxCurrentA != null
              ? t('charge.maxCurrent', { amps: formatNumber(kind.maxCurrentA, 1, 0) })
              : null,
        }))
      : [
          {
            key: 'all',
            title: null,
            prices: pricing as PriceParts,
            restrictions: pricing.restrictions,
            // The prices are not AC-only at a station with AC and DC EVSEs, so the limit names AC.
            current:
              pricing.maxCurrentA != null
                ? t(pricing.chargingKind === 'ac' ? 'charge.maxCurrent' : 'charge.maxCurrentAc', {
                    amps: formatNumber(pricing.maxCurrentA, 1, 0),
                  })
                : null,
          },
        ];

  // Each explanation stands once, under the first price it explains.
  const explained = new Set<string>();
  const rowsOf = (prices: PriceParts): PriceRow[] =>
    priceRows(prices, format, pricing.idleGraceMinutes, t).map((row) => {
      if (row.hint == null) return row;
      if (explained.has(row.hint)) return { ...row, hint: null };
      explained.add(row.hint);
      return row;
    });
  const blockRows = blocks.map((block) => rowsOf(shownPrices(block.prices)));
  const otherRows = others.map((other) => rowsOf(other));

  // Free charging is one line, whatever the kinds are called.
  if (others.length === 0 && blockRows.every((rows) => rows.length === 0)) {
    return (
      <Card testID="pricing" className="items-center gap-1">
        <Text weight="semibold" className="text-base">
          {t('charge.pricingFree')}
        </Text>
        {blocks.length === 1 ? (
          <Note testID="pricing-current-limit" text={blocks[0]?.current ?? null} />
        ) : null}
      </Card>
    );
  }

  // One tax note when every price has the same rate, else one under each.
  const rates = new Set(
    [...blocks.map((b) => b.prices), ...others].map((p) => amountOf(p.taxRate)),
  );
  const sharedTax = rates.size === 1;
  const timed = [...blocks, ...others].some((b) => isTimeRestriction(b.restrictions));

  return (
    <Card testID="pricing" className="gap-3">
      <Text variant="title" accessibilityRole="header">
        {t('charge.price.title')}
      </Text>
      {blocks.map((block, index) => (
        <View key={block.key} testID={`pricing-${block.key}`} className="gap-1.5">
          {block.title != null ? (
            <Text weight="semibold" className="text-xs">
              {block.title}
            </Text>
          ) : null}
          <Condition label={restrictionLabel(block.restrictions, t)} />
          <PriceTable rows={blockRows[index] ?? []} />
          {sharedTax ? null : (
            <Note
              testID={`pricing-tax-note-${block.key}`}
              text={taxNote(block.prices.taxRate, priceDisplay, t)}
            />
          )}
          <Note
            testID={`pricing-current-limit${block.key === 'all' ? '' : `-${block.key}`}`}
            text={block.current}
          />
        </View>
      ))}
      {others.length > 0 ? (
        <View
          testID="pricing-other-times"
          className="gap-2.5 border-t border-muted-foreground/30 pt-2.5"
        >
          <Text weight="semibold" className="text-xs">
            {t('charge.price.otherTimes')}
          </Text>
          {others.map((other, index) => (
            <View key={index} className="gap-1">
              <Condition
                label={[
                  ...(other.chargingKind != null
                    ? [
                        t(
                          other.chargingKind === 'ac'
                            ? 'charge.chargingKindAc'
                            : 'charge.chargingKindDc',
                        ),
                      ]
                    : []),
                  restrictionLabel(other.restrictions, t) ?? t('charge.price.allOtherTimes'),
                ].join(', ')}
              />
              <PriceTable rows={otherRows[index] ?? []} />
              {sharedTax ? null : <Note text={taxNote(other.taxRate, priceDisplay, t)} />}
            </View>
          ))}
        </View>
      ) : null}
      <View className="gap-1">
        {sharedTax ? (
          <Note
            testID="pricing-tax-note"
            text={taxNote(blocks[0]?.prices.taxRate ?? null, priceDisplay, t)}
          />
        ) : null}
        {pricing.priceChangesDuringSession === true ? (
          <Note testID="pricing-changes" text={t('charge.priceChangesDuringSession')} />
        ) : others.length > 0 ? (
          <Note testID="pricing-fixed" text={t('charge.price.fixedAtStart')} />
        ) : null}
        {timed && pricing.timezone != null ? (
          <Note text={localTimeText(pricing.timezone, t)} />
        ) : null}
        {holdCents != null && holdCents > 0 ? (
          <Note
            testID="pricing-hold"
            text={t('charge.preAuthHold', { amount: formatCurrency(holdCents, pricing.currency) })}
          />
        ) : null}
      </View>
    </Card>
  );
}
