import { Button, Card, Text } from '@ds'
import { DEVICE_MODEL_LABELS, type FirmwareImage } from './types.ts'

export function ReleaseNotesDetail({ image, onBack }: { image: FirmwareImage; onBack: () => void }) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Button variant="secondary" size="sm" onPress={onBack}>
          ← Back
        </Button>
      </div>

      <div className="flex flex-col gap-1">
        <Text variant="display">
          {DEVICE_MODEL_LABELS[image.deviceModel]} {image.version ? `v${image.version}` : ''}
        </Text>
        <Text variant="caption" muted>
          Published {new Date(image.uploadedAt).toLocaleString()}
        </Text>
      </div>

      <Card padding="lg">
        <Text variant="title">Release notes</Text>
        <p className="mt-3 max-w-prose text-sm whitespace-pre-wrap text-text-heading">
          {image.notes || 'No release notes for this version.'}
        </p>
      </Card>
    </div>
  )
}
