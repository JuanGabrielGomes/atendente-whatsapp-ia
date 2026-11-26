import Link from 'next/link';

export default function Inicio() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6">
      <p className="rotulo">glim. salon</p>
      <h1 className="mt-3 text-[44px] font-medium leading-none tracking-[-0.04em]">agenda e painel do salão</h1>
      <Link href="/painel" className="faceta mt-10 inline-flex h-11 w-fit items-center bg-acento px-6 font-medium text-sobre-acento">
        Entrar no painel
      </Link>
    </main>
  );
}
