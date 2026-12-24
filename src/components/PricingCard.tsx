// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Clock } from '@/components/icons';
import { Card, Text } from '@/components/ui';
import { hsl } from '@/lib/theme';
import {
  formatCurrency,
  formatFlatPrice,
  formatNumber,
  formatTime,
  formatUnitPrice,
} from '@/lib/format';
import {
  formatTaxRatePercent,
  priceForDisplay,
  resolveTaxBasis,
  type PriceDisplay,
  type TaxBasis,
} from '@/lib/price-display';
import { localTimeText } from '@/lib/local-time-text';
import { isTimeRestriction, restrictionLabel } from '@/lib/restrictions';
import type { OtherPrice, PriceParts, PricingInfo } from '@/features/charge';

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

/** The same parts as one line: "$0.68/kWh, $0.10/min, start $2.50, idle $0.50/min". */
function compactPrices(rows: PriceRow[], t: TFunction): string {
  if (rows.length === 0) return t('charge.pricingFree');
  return rows
    .map(({ part, value }) =>
      part === 'session' || part === 'idle' || part === 'reservation'
        ? t(`charge.price.short.${part}`, { price: value })
        : value,
    )
    .map((text) => text.replace(/ /g, '\u00a0')) // A line breaks between the parts, never inside one.
    .join(', ');
}

/** One period: when it applies, and its prices in one line. */
function Period({
  label,
  rows,
  tax,
  testID,
}: {
  label: string;
  rows: PriceRow[];
  tax: string | null;
  testID?: string;
}): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <View testID={testID} accessible>
      <Text className="text-sm text-muted-foreground">{label}</Text>
      <Text weight="medium" tabular className="text-sm">
        {compactPrices(rows, t)}
      </Text>
      <Note text={tax} />
    </View>
  );
}

/**
 * Everything a driver can be charged at a charger, on the screen where they
 * decide. Always open: the prices of now, part by part; the prices that follow
 * within the next hours; the prices from an energy amount on; tax, the hold and
 * whether the price can change. The other periods stand behind a button that
 * names how many there are. The same parts, order and words as PricingDisplay
 * in the driver portal. The prices come from the API, from the resolver that bills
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
  // Kept while the screen is open, also when the prices are read again.
  const [open, setOpen] = React.useState(false);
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
  const next = pricing.nextPrices ?? [];
  const isEnergyStep = (other: OtherPrice): boolean =>
    other.restrictions?.energyThresholdKwh != null;
  const energySteps = others.filter(isEnergyStep);
  const periods = others.filter((other) => !isEnergyStep(other) && other.isNext !== true);
  const rates = new Set(
    [...blocks.map((b) => b.prices), ...next, ...others].map((p) => amountOf(p.taxRate)),
  );
  const sharedTax = rates.size === 1;
  const timed =
    next.length > 0 || [...blocks, ...others].some((b) => isTimeRestriction(b.restrictions));
  const kindName = (kind: 'ac' | 'dc' | null): string[] =>
    kind == null ? [] : [t(kind === 'ac' ? 'charge.chargingKindAc' : 'charge.chargingKindDc')];
  const period = (
    key: string,
    prices: PriceParts & { chargingKind: 'ac' | 'dc' | null },
    when: string,
    testID?: string,
  ): React.JSX.Element => (
    <Period
      key={key}
      testID={testID}
      label={[...kindName(prices.chargingKind), when].join(', ')}
      rows={priceRows(shownPrices(prices), format, pricing.idleGraceMinutes, t)}
      tax={sharedTax ? null : taxNote(prices.taxRate, priceDisplay, t)}
    />
  );
  const when = (other: OtherPrice): string =>
    restrictionLabel(other.restrictions, t) ?? t('charge.price.allOtherTimes');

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
      {next.length + energySteps.length > 0 ? (
        <View className="gap-2 border-t border-muted-foreground/30 pt-2.5">
          {next.map((n) =>
            period(
              `next-${n.chargingKind ?? 'all'}`,
              n,
              t('charge.price.from', { time: formatTime(n.startsAt, pricing.timezone ?? 'UTC') }),
              'pricing-next',
            ),
          )}
          {energySteps.map((step, index) =>
            period(`energy-${String(index)}`, step, when(step), 'pricing-energy-step'),
          )}
        </View>
      ) : null}
      {periods.length > 0 ? (
        <View className="gap-2">
          <Pressable
            testID="pricing-show-all"
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((v) => !v)}
            className="min-h-11 flex-row items-center justify-between gap-2 rounded-lg border border-muted-foreground/40 px-3 py-2.5 active:opacity-80"
          >
            <Text weight="medium" className="flex-1 text-sm">
              {open
                ? t('charge.price.showFewer')
                : t('charge.price.showAll', { count: periods.length })}
            </Text>
            {open ? (
              <ChevronDown size={16} color={hsl('mutedForeground')} />
            ) : (
              <ChevronRight size={16} color={hsl('mutedForeground')} />
            )}
          </Pressable>
          {open ? (
            <View testID="pricing-other-times" className="gap-2">
              {periods.map((other, index) => period(String(index), other, when(other)))}
            </View>
          ) : null}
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
        ) : others.length + next.length > 0 ? (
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
