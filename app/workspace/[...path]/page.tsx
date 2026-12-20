import { openDirectory } from '@/components/directory/page'

export default async function Page({ params }: { params: Promise<{ path: string[] }> }) {
  return openDirectory((await params).path)
}
