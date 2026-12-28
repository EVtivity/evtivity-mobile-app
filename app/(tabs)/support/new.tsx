// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import { View, Pressable } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from '@/components/icons';
import { AiConsentStep } from '@/components/support/AiConsentStep';
import {
  Screen,
  Text,
  Field,
  Button,
  Sheet,
  Spinner,
  Card,
  BackButton,
  useToast,
  useApiErrorToast,
  OptionRow,
} from '@/components/ui';
import { hsl, useSurfaceTextVars } from '@/lib/theme';
import { ApiError } from '@/lib/api';
import { resolveLegalUrls } from '@/lib/config';
import { useBranding } from '@/features/app-info';
import {
  useCreateCase,
  useDriverAiNoticeVersion,
  consentLanguage,
  SUPPORT_CATEGORIES,
  type SupportCategory,
  type CreateCaseInput,
  type DriverAiConsentDecision,
} from '@/features/support';
import { useDraft } from '@/lib/draft';

interface CaseDraft {
  subject: string;
  description: string;
  category: SupportCategory;
}

const EMPTY_DRAFT: CaseDraft = { subject: '', description: '', category: 'general_inquiry' };

export default function NewSupportCaseScreen(): React.JSX.Element {
  const surfaceVars = useSurfaceTextVars();
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const toast = useToast();
  const showApiError = useApiErrorToast();
  const params = useLocalSearchParams<{ sessionId?: string; stationId?: string }>();
  const create = useCreateCase();
  const driverAi = useDriverAiNoticeVersion();
  const { data: branding } = useBranding();

  const [draft, setDraft] = useDraft<CaseDraft>(
    `support-new:${params.sessionId ?? ''}:${params.stationId ?? ''}`,
    EMPTY_DRAFT,
  );
  const { subject, description, category } = draft;
  const edit = (change: Partial<CaseDraft>): void => setDraft((now) => ({ ...now, ...change }));
  const [pickerOpen, setPickerOpen] = React.useState(false);
  // The driver's AI choice for this request: none until a press, never
  // remembered across cases.
  const [aiChoice, setAiChoice] = React.useState<{
    decision: DriverAiConsentDecision;
    noticeVersion: number;
  } | null>(null);

  const noticeVersion = driverAi.noticeVersion;
  const aiOffered = noticeVersion != null;

  const onSubmit = async (): Promise<void> => {
    const trimmedSubject = subject.trim();
    const trimmedDescription = description.trim();
    if (trimmedSubject.length === 0 || trimmedDescription.length === 0) return;

    const input: CreateCaseInput = {
      subject: trimmedSubject,
      description: trimmedDescription,
      category,
      ...(params.sessionId != null ? { sessionId: params.sessionId } : {}),
      ...(params.stationId != null ? { stationId: params.stationId } : {}),
      ...(aiOffered && aiChoice != null
        ? {
            aiConsent: {
              decision: aiChoice.decision,
              noticeVersion: aiChoice.noticeVersion,
              language: consentLanguage(i18n.language),
            },
          }
        : {}),
    };

    try {
      const created = await create.mutateAsync(input);
      setDraft(EMPTY_DRAFT);
      toast.show(t('support.caseCreated'), 'success');
      router.replace({ pathname: '/support/[id]', params: { id: created.id } });
    } catch (err) {
      showApiError(err);
      // The notice changed on the server: reload it and ask again.
      if (err instanceof ApiError && err.code === 'DRIVER_AI_NOTICE_OUTDATED') {
        setAiChoice(null);
        driverAi.refetch();
      }
    }
  };

  if (driverAi.isLoading) {
    return (
      <Screen scroll>
        <BackButton />
        <Spinner />
      </Screen>
    );
  }

  if (noticeVersion != null && aiChoice == null) {
    return (
      <Screen scroll>
        <BackButton />
        <Text variant="h1" className="mb-4">
          {t('support.newCase')}
        </Text>
        <AiConsentStep
          noticeVersion={noticeVersion}
          privacyUrl={resolveLegalUrls(branding?.portalUrl).privacy}
          onChoose={(decision) => setAiChoice({ decision, noticeVersion })}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <BackButton />
      <Text variant="h1" className="mb-4">
        {t('support.newCase')}
      </Text>

      {aiOffered && aiChoice != null ? (
        <Card flat testID="support-ai-choice" className="flex-row items-center gap-3">
          <View className="flex-1 gap-0.5">
            <Text className="text-xs text-muted-foreground">{t('support.ai.choiceTitle')}</Text>
            <Text weight="semibold" className="text-sm">
              {t(aiChoice.decision === 'granted' ? 'support.ai.choiceAi' : 'support.ai.choiceTeam')}
            </Text>
          </View>
          <Button
            testID="support-ai-change"
            variant="ghost"
            size="sm"
            title={t('support.ai.changeChoice')}
            onPress={() => setAiChoice(null)}
          />
        </Card>
      ) : null}

      <Field
        testID="support-subject"
        label={t('support.subject')}
        value={subject}
        onChangeText={(value) => edit({ subject: value })}
        maxLength={255}
      />

      <View className="gap-2">
        <Text variant="label">{t('support.category')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t('support.category')}, ${t(`support.categories.${category}`)}`}
          onPress={() => setPickerOpen(true)}
          style={surfaceVars}
          className="h-[52px] flex-row items-center justify-between rounded-xl border-2 border-border bg-muted px-4"
        >
          <Text variant="body">{t(`support.categories.${category}`)}</Text>
          <ChevronDown size={18} color={hsl('mutedForeground')} />
        </Pressable>
      </View>

      <Field
        testID="support-description"
        label={t('support.description')}
        value={description}
        onChangeText={(value) => edit({ description: value })}
        multiline
        numberOfLines={5}
        maxLength={5000}
        className="h-32 py-3"
      />

      <Button
        testID="support-submit"
        title={t('support.submit')}
        loading={create.isPending}
        disabled={subject.trim().length === 0 || description.trim().length === 0}
        onPress={() => void onSubmit()}
        className="mt-2"
      />

      <Sheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={t('support.category')}
      >
        <View className="gap-1">
          {SUPPORT_CATEGORIES.map((c) => (
            <OptionRow
              key={c}
              label={t(`support.categories.${c}`)}
              selected={c === category}
              onPress={() => {
                edit({ category: c });
                setPickerOpen(false);
              }}
            />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}
