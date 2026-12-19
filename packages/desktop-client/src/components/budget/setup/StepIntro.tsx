import type { ReactNode } from 'react';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type StepIntroProps = { title: ReactNode; children?: ReactNode };

/** What the step comes to, in one sentence, and what it rests on. */
export function StepIntro({ title, children }: StepIntroProps) {
  const { isNarrowWidth } = useResponsive();
  return (
    <View style={{ gap: 6 }}>
      <h2
        style={{
          margin: 0,
          fontSize: isNarrowWidth ? 20 : 22,
          fontWeight: 600,
          lineHeight: 1.3,
          textWrap: 'balance',
        }}
      >
        {title}
      </h2>
      {children && (
        <p
          style={{
            margin: 0,
            maxWidth: '76ch',
            fontSize: 15,
            lineHeight: 1.5,
            color: theme.pageTextSubdued,
          }}
        >
          {children}
        </p>
      )}
    </View>
  );
}
