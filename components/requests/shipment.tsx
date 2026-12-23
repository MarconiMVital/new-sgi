'use client'

import { Button } from '@/components/ui/button'
import { AttachmentPicker } from '@/components/files/dialog'
import { ReferenceField } from '@/components/directory/fields'
import { shipmentParty } from '@/lib/requests/contracts'
import type { ShipmentDraft } from './model'

const parties = shipmentParty.array()

export function ShipmentFields({
  context,
  shipment,
  direct,
  senderName,
  errors,
  update,
}: {
  context: string
  shipment: ShipmentDraft
  direct: boolean
  senderName?: string | null
  errors: Record<string, string>
  update: (shipment: ShipmentDraft) => void
}) {
  function field(
    name: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    numeric = false,
  ) {
    return (
      <div className="auth-field">
        <label htmlFor={name}>{label}</label>
        <input
          id={name}
          name={name}
          required
          value={value}
          inputMode={numeric ? 'numeric' : 'text'}
          onChange={(e) => onChange(e.currentTarget.value)}
          aria-invalid={!!errors[name]}
          aria-describedby={errors[name] ? name + '-error' : undefined}
        />
        {errors[name] && (
          <p className="auth-error" id={name + '-error'}>
            {errors[name]}
          </p>
        )}
      </div>
    )
  }
  return (
    <>
      <section className="platform-card">
        <h2>Transporte e destinatário</h2>
        {field(
          'transport_need',
          'Necessidade de transporte',
          shipment.transport_need,
          (transport_need) => update({ ...shipment, transport_need }),
        )}
        <ReferenceField
          context={context}
          name="recipient_account_id"
          label="Destinatário"
          collection="requests"
          path="shipment-parties"
          schema={parties}
          selected={shipment.recipient}
          onSelect={(recipient) => update({ ...shipment, recipient })}
          error={errors.recipient_account_id}
        />
        {direct ? (
          <ReferenceField
            context={context}
            name="sender_account_id"
            label="Outro remetente · opcional"
            collection="requests"
            path="shipment-parties"
            schema={parties}
            selected={shipment.sender}
            required={false}
            description={'Remetente padrão' + (senderName ? ' · ' + senderName : ' · sua conta')}
            onSelect={(sender) => update({ ...shipment, sender })}
            error={errors.sender_account_id}
          />
        ) : (
          <p>Remetente · {shipment.sender?.name ?? senderName ?? 'Sua conta'}</p>
        )}
      </section>
      <section className="platform-card">
        <h2>Itens do envio</h2>
        {errors.items && (
          <p className="auth-error" role="alert">
            {errors.items}
          </p>
        )}
        {shipment.items.map((item, index) => (
          <fieldset key={index} className="request-review-line">
            <legend>Item {index + 1}</legend>
            {(['description', 'quantity'] as const).map((k) => (
              <div key={k}>
                {field(
                  k + '-' + index,
                  k === 'description' ? 'Descrição' : 'Quantidade',
                  item[k],
                  (value) =>
                    update({
                      ...shipment,
                      items: shipment.items.map((old, i) =>
                        i === index ? { ...old, [k]: value } : old,
                      ),
                    }),
                  k === 'quantity',
                )}
              </div>
            ))}
            <Button
              variant="outline"
              aria-label={'Remover item ' + (index + 1)}
              disabled={shipment.items.length === 1}
              onClick={() =>
                update({ ...shipment, items: shipment.items.filter((_, i) => i !== index) })
              }
            >
              Remover item
            </Button>
          </fieldset>
        ))}
        <Button
          variant="outline"
          onClick={() =>
            update({ ...shipment, items: [...shipment.items, { description: '', quantity: '1' }] })
          }
        >
          Adicionar item
        </Button>
      </section>
      <section className="platform-card">
        <h2>Observações e anexos do envio</h2>
        <label className="auth-field">
          Observações do envio · opcional
          <textarea
            value={shipment.shipment_notes}
            onChange={(e) => update({ ...shipment, shipment_notes: e.target.value })}
          />
        </label>
        {shipment.attachments.map((f) => (
          <div key={f.id} className="request-head">
            <span>{f.name}</span>
            <Button
              variant="outline"
              aria-label={'Remover ' + f.name}
              onClick={() =>
                update({
                  ...shipment,
                  attachments: shipment.attachments.filter((other) => other.id !== f.id),
                })
              }
            >
              Remover
            </Button>
          </div>
        ))}
        {errors.attachments && (
          <p role="alert" className="auth-error">
            {errors.attachments}
          </p>
        )}
        <AttachmentPicker
          context={context}
          purpose="material_attachment"
          onReady={(file) => update({ ...shipment, attachments: [...shipment.attachments, file] })}
        />
      </section>
    </>
  )
}
