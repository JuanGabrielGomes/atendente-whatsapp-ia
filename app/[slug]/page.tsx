import { redirect } from 'next/navigation';

// O link da bio do salão pode ser só /<slug>: leva direto para a agenda.
export default async function PaginaSalao({ params }: { params: Promise<{ slug: string }> }) {
  redirect(`/${(await params).slug}/agendar`);
}
