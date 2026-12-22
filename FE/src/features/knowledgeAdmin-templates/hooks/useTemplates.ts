import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAccount } from '@/features/auth'
import {
  createTemplate,
  getTemplate,
  getTemplateFile,
  getTemplates,
  submitTemplate,
  saveConfiguration,
  uploadTemplateFile,
  setTemplateStatus,
} from '../api/templatesApi'
import { templatesKeys } from '../api/queryKeys'
import type {
  ManagedTemplate,
  ManagedTemplateVersion,
  NewTemplateInput,
} from '../types'

export function useTemplates() {
  return useQuery({
    queryKey: templatesKeys.list(),
    queryFn: ({ signal }) => getTemplates(signal),
  })
}

export function useManagedTemplate(id: string) {
  const qc = useQueryClient()
  const { name } = useAccount('knowledge')
  const query = useQuery({
    queryKey: templatesKeys.detail(id),
    queryFn: ({ signal }) => getTemplate(id, signal),
  })
  return {
    template: query.data ?? null,
    isLoading: query.isLoading,
    error: query.error,
    setStatus: async (status: ManagedTemplate['status']) => {
      await setTemplateStatus(id, status, name)
      // Danh sách và chi tiết cùng đổi
      await qc.invalidateQueries({ queryKey: templatesKeys.all })
    },
    save: async (input: Parameters<typeof saveConfiguration>[0]) => {
      await saveConfiguration(input)
      await qc.invalidateQueries({ queryKey: templatesKeys.all })
    },
    submit: async (revision: string) => {
      await submitTemplate(id, revision)
      await qc.invalidateQueries({ queryKey: templatesKeys.all })
    },
    uploadFile: async (file: File, revision: string) => {
      await uploadTemplateFile(id, file, revision)
      await qc.invalidateQueries({ queryKey: templatesKeys.all })
    },
  }
}

/** The sample .docx of a version, when the server holds one; uploads and publishes refresh it with the template */
export function useTemplateFile(id: string, version: ManagedTemplateVersion) {
  return useQuery({
    queryKey: [
      ...templatesKeys.detail(id),
      'file',
      version.id,
      version.revision,
      !!version.checking,
    ],
    queryFn: ({ signal }) =>
      getTemplateFile(
        id,
        version.id,
        !!version.checking,
        version.revision,
        signal
      ),
    enabled: Boolean(version.hasFile),
  })
}

export function useCreateTemplate() {
  const qc = useQueryClient()
  const { name } = useAccount('knowledge')
  return async (file: File | null, input: NewTemplateInput) => {
    const id = await createTemplate(file, input, name)
    await qc.invalidateQueries({ queryKey: templatesKeys.all })
    return id
  }
}
