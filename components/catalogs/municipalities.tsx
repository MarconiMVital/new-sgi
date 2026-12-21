'use client'
import { useState } from 'react'
import Link from 'next/link'
import { CityField } from '@/components/platform/city'
import { Button } from '@/components/ui/button'
import type { City } from '@/lib/platform/contracts'
import { catalogRoot } from './routes'

export function Municipalities({
  context,
  onHeading,
}: {
  context: string
  onHeading: (title: string) => void
}) {
  const [selected, setSelected] = useState<City | null>(null),
    [choosing, setChoosing] = useState(true)
  return (
    <div className="platform-grid">
      <section className="platform-card">
        <h2>{choosing ? 'Consultar por nome e UF' : 'Resultado da consulta'}</h2>
        {choosing ? (
          <CityField
            context={context}
            directory
            catalog
            initial={selected}
            onSelect={(c) => {
              if (c) {
                onHeading('Município selecionado')
                setSelected(c)
                setChoosing(false)
              }
            }}
          />
        ) : (
          selected && (
            <>
              <div className="directory-property" role="status">
                <strong>
                  {selected.name} / {selected.uf}
                </strong>
                <span>Código IBGE · {selected.code}</span>
              </div>
              <div className="platform-actions">
                <Button
                  variant="outline"
                  onClick={() => {
                    onHeading('')
                    setChoosing(true)
                  }}
                >
                  Alterar município
                </Button>
                <Button asChild>
                  <Link href={catalogRoot}>Concluir</Link>
                </Button>
              </div>
            </>
          )
        )}
      </section>
      <aside className="platform-card">
        <h2>Identificação</h2>
        <p>A unidade e o veículo guardam o município selecionado pelo código do IBGE.</p>
      </aside>
    </div>
  )
}
