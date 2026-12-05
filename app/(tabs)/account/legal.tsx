// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Scale } from '@/components/icons';
import {
  BackButton,
  Badge,
  Button,
  Card,
  EmptyState,
  Screen,
  Spinner,
  Text,
} from '@/components/ui';
import { LegalText } from '@/components/legal/LegalText';
import { ApiError, apiErrorMessage } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { currentAppLanguage } from '@/lib/i18n';
import { legalDocumentNameKey, type DriverLegalDocument } from '@/lib/legal';
import { hsl } from '@/lib/theme';
import { useDriverLegal } from '@/features/legal';

function LegalDocumentCard({ doc }: { doc: DriverLegalDocument }): React.JSX.Element | null {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  if (doc.current == null) return null;
  return (
    <Card testID={`legal-info-${doc.type}`} className="gap-3">
      <View className="gap-1">
        <Text variant="h3">{t(legalDocumentNameKey(doc.type))}</Text>
        <Text variant="caption">
          {t('legal.versionPublished', {
            number: doc.current.number,
            date: formatDate(doc.current.publishedAt),
          })}
        </Text>
      </View>
      {doc.acceptance == null ? (
        <Badge label={t('legal.notAnswered')} variant="secondary" />
      ) : (
        <Badge
          label={t(`legal.answered.${doc.acceptance.kind}`, {
            number: doc.acceptance.versionNumber,
            date: formatDate(doc.acceptance.acceptedAt),
          })}
          variant={doc.owed ? 'warning' : 'success'}
        />
      )}
      <Pressable
        testID={`legal-info-toggle-${doc.type}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        className="flex-row items-center gap-1.5 self-start py-1"
      >
        {open ? (
          <ChevronDown size={16} color={hsl('primary')} />
        ) : (
          <ChevronRight size={16} color={hsl('primary')} />
        )}
        <Text weight="semibold" className="text-sm text-primary">
          {open ? t('legal.hideFullText') : t('legal.readFullText')}
        </Text>
      </Pressable>
      {open ? <LegalText testID={`legal-info-text-${doc.type}`} html={doc.current.html} /> : null}
    </Card>
  );
}

/**
 * Account > Legal Information: each document's current version and date, the
 * driver's own answer and the full text (GET /v1/portal/legal), at any time
 * after sign-in.
 */
export default function LegalInformationScreen(): React.JSX.Element {
  const { t } = useTranslation();
  const query = useDriverLegal(currentAppLanguage());

  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('legal.title')}
      </Text>
      {query.isLoading ? (
        <Spinner />
      ) : query.isError || query.data == null ? (
        <EmptyState
          title={
            query.error instanceof ApiError
              ? apiErrorMessage(query.error, t)
              : t('common.somethingWrong')
          }
          action={
            <Button
              testID="legal-info-retry"
              title={t('common.retry')}
              onPress={() => void query.refetch()}
            />
          }
        />
      ) : query.data.documents.every((d) => d.current == null) ? (
        <EmptyState
          icon={<Scale size={32} color={hsl('mutedForeground')} />}
          title={t('legal.nonePublished')}
        />
      ) : (
        query.data.documents.map((doc) => <LegalDocumentCard key={doc.type} doc={doc} />)
      )}
    </Screen>
  );
}
