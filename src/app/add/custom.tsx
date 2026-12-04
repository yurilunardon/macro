import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { FoodForm } from '@/components/food-form';
import { useAddFlowParams } from '@/hooks/use-add-flow';
import { newFoodDraft } from '@/hooks/new-food-draft';

export default function CustomFoodScreen() {
  const router = useRouter();
  const { foodId, barcode, forward } = useAddFlowParams();
  const given = useLocalSearchParams<{ draft?: string }>().draft === '1';
  const [draft] = useState(() => (given ? newFoodDraft.get() : null));

  return (
    <>
      <Stack.Screen options={{ title: foodId !== null ? 'Correggi alimento' : 'Nuovo alimento' }} />
      <FoodForm
        foodId={foodId}
        initialBarcode={barcode}
        initialFields={draft?.fields}
        note={draft?.note}
        labelRoute="/add/label"
        onSaved={(id, created) => {
          newFoodDraft.clear();
          // Back to the meal Gemini read, with this food in it.
          if (created && draft?.onSaved) {
            draft.onSaved(id);
            router.back();
            return;
          }
          // A new food goes straight to choosing the quantity; an edit returns to where it came from.
          if (created) router.replace({ pathname: '/add/food', params: { ...forward, foodId: id } });
          else router.back();
        }}
      />
    </>
  );
}
