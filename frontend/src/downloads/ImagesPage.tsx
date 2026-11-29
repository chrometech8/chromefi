import { useEffect, useRef, useState } from 'react'
import { Alert, Badge, Button, Card, Spinner, Table, Text, TextField, type TableColumn } from '@ds'
import { apiDelete, apiGet, apiPatch, apiPostForm } from '../api.ts'
import { DEVICE_MODEL_LABELS, formatFileSize, type DeviceModel, type FirmwareImage } from './types.ts'
import { ReleaseNotesDetail } from './ReleaseNotesDetail.tsx'

export function ImagesPage({ deviceModel }: { deviceModel: DeviceModel }) {
  const [images, setImages] = useState<FirmwareImage[] | undefined>()
  const [error, setError] = useState<string>()
  const [version, setVersion] = useState('')
  const [notes, setNotes] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string>()
  const [selectedImage, setSelectedImage] = useState<FirmwareImage>()
  const fileInputRef = useRef<HTMLInputElement>(null)

  function load() {
    apiGet(`/downloads/images/?device_model=${deviceModel}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        setImages((await response.json()) as FirmwareImage[])
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  useEffect(load, [deviceModel])

  async function handleUpload() {
    const file = fileInputRef.current?.files?.[0]
    if (!file) {
      setUploadError('Choose a .bin file first.')
      return
    }
    setUploading(true)
    setUploadError(undefined)
    const formData = new FormData()
    formData.set('device_model', deviceModel)
    formData.set('version', version)
    formData.set('notes', notes)
    formData.set('file', file)
    const response = await apiPostForm('/downloads/images/', formData).catch(() => null)
    setUploading(false)
    if (!response) {
      setUploadError('Could not reach the server.')
      return
    }
    if (!response.ok) {
      const detail = await response
        .json()
        .then((data: unknown) => (typeof data === 'object' && data && 'detail' in data ? (data as { detail?: unknown }).detail : undefined))
        .catch(() => undefined)
      setUploadError(typeof detail === 'string' ? detail : 'Could not upload that file. Try again.')
      return
    }
    setVersion('')
    setNotes('')
    if (fileInputRef.current) fileInputRef.current.value = ''
    load()
  }

  async function handleToggleActive(image: FirmwareImage) {
    const response = await apiPatch(`/downloads/images/${image.id}/`, { is_active: !image.isActive }).catch(() => null)
    if (response?.ok) load()
  }

  async function handleDelete(image: FirmwareImage) {
    if (!window.confirm(`Delete ${image.originalFilename || 'this image'}? This can't be undone.`)) return
    const response = await apiDelete(`/downloads/images/${image.id}/`).catch(() => null)
    if (response?.ok || response?.status === 204) load()
  }

  const columns: TableColumn<FirmwareImage>[] = [
    { key: 'version', header: 'Version', render: (i) => i.version || '—' },
    { key: 'originalFilename', header: 'File', render: (i) => <span className="font-mono text-sm">{i.originalFilename}</span> },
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
    { key: 'uploadedByEmail', header: 'Uploaded By', render: (i) => i.uploadedByEmail || '—' },
    { key: 'uploadedAt', header: 'Uploaded', render: (i) => new Date(i.uploadedAt).toLocaleString() },
    { key: 'isActive', header: 'Status', render: (i) => <Badge tone={i.isActive ? 'success' : 'neutral'}>{i.isActive ? 'Active' : 'Hidden'}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      srOnly: true,
      render: (i) => (
        <div className="flex items-center justify-end gap-2">
          <a href={i.url} download={i.originalFilename}>
            <Button variant="secondary" size="sm">
              Download
            </Button>
          </a>
          <Button variant="secondary" size="sm" onPress={() => void handleToggleActive(i)}>
            {i.isActive ? 'Hide' : 'Unhide'}
          </Button>
          <Button variant="danger" size="sm" onPress={() => void handleDelete(i)}>
            Delete
          </Button>
        </div>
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
        Firmware images for this router model. Anything left "Active" shows up on every member's own Downloads page. Only the
        latest upload per device model is retained -- uploading a new one replaces the previous file.
      </Text>

      <Card padding="lg">
        <div className="flex flex-col gap-4">
          <Text variant="title">Upload a new image</Text>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <TextField label="Version (optional)" value={version} onChange={setVersion} hint="e.g. 2026.11.28 or v1.2.0" />
            <TextField label="Release notes (optional)" value={notes} onChange={setNotes} />
            <div className="flex flex-col gap-1">
              <label htmlFor="firmware-file" className="text-sm font-medium text-text-heading">
                File (.bin)
              </label>
              <input
                id="firmware-file"
                ref={fileInputRef}
                type="file"
                accept=".bin"
                className="rounded-md border border-border bg-bg px-3 py-2 text-sm text-text-heading outline-none focus:border-accent"
              />
            </div>
          </div>
          {uploadError && <Alert tone="danger">{uploadError}</Alert>}
          <div>
            <Button onPress={() => void handleUpload()} loading={uploading}>
              Upload
            </Button>
          </div>
        </div>
      </Card>

      {error && <Alert tone="danger">Could not load images ({error}).</Alert>}
      {!images && !error && <Spinner fullPage />}

      {images && (
        <Card>
          <Table columns={columns} rows={images} getRowKey={(i) => String(i.id)} emptyMessage="No images uploaded yet." />
        </Card>
      )}
    </div>
  )
}
