import { useEffect, useState } from 'react'
import { Alert, Button, Card, Spinner, Table, Text, type TableColumn } from '@ds'
import { apiGet } from '../api.ts'
import { DEVICE_MODEL_LABELS, formatFileSize, type DeviceModel, type FirmwareImage } from './types.ts'
import { ReleaseNotesDetail } from './ReleaseNotesDetail.tsx'

export function DownloadsPage({ deviceModel }: { deviceModel: DeviceModel }) {
  const [images, setImages] = useState<FirmwareImage[] | undefined>()
  const [error, setError] = useState<string>()
  const [selectedImage, setSelectedImage] = useState<FirmwareImage>()

  useEffect(() => {
    apiGet(`/downloads/?device_model=${deviceModel}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setImages((await response.json()) as FirmwareImage[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [deviceModel])

  const columns: TableColumn<FirmwareImage>[] = [
    { key: 'version', header: 'Version', render: (i) => i.version || '—' },
    {
      key: 'notes',
      header: 'Release Notes',
      wrap: true,
      render: (i) =>
        i.notes ? (
          <button
            type="button"
            onClick={() => setSelectedImage(i)}
            className="line-clamp-2 max-w-xs cursor-pointer border-none bg-transparent p-0 text-left text-sm text-accent hover:underline"
          >
            {i.notes}
          </button>
        ) : (
          '—'
        ),
    },
    { key: 'fileSize', header: 'Size', render: (i) => formatFileSize(i.fileSize) },
    { key: 'uploadedAt', header: 'Published', render: (i) => new Date(i.uploadedAt).toLocaleDateString() },
    {
      key: 'actions',
      header: 'Actions',
      srOnly: true,
      render: (i) => (
        <a href={i.url} download={i.originalFilename}>
          <Button size="sm">Download</Button>
        </a>
      ),
    },
  ]

  if (selectedImage) {
    return <ReleaseNotesDetail image={selectedImage} onBack={() => setSelectedImage(undefined)} />
  }

  return (
    <div className="flex flex-col gap-6">
      <Text variant="display">{DEVICE_MODEL_LABELS[deviceModel]}</Text>
      <Text variant="caption" muted>
        Firmware images for this router model, published by ChromeFi Manager.
      </Text>

      {error && <Alert tone="danger">Could not load downloads ({error}).</Alert>}
      {!images && !error && <Spinner fullPage />}

      {images && (
        <Card>
          <Table columns={columns} rows={images} getRowKey={(i) => String(i.id)} emptyMessage="No images published yet." />
        </Card>
      )}
    </div>
  )
}
