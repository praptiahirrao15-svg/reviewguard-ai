import { zodResolver } from '@hookform/resolvers/zod'
import { Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { AdminNav } from '../components/admin/AdminNav'
import { supabase } from '../lib/supabase'
import { classificationSettingsSchema, type ClassificationSettingsForm } from '../validation/admin'

export default function AdminClassificationSettingsPage() {
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const { register, reset, handleSubmit, watch, formState: { errors, isSubmitting } } = useForm<ClassificationSettingsForm>({
    resolver: zodResolver(classificationSettingsSchema),
    defaultValues: { genuineMaxProbability: 30, suspiciousMaxProbability: 60, ruleWeightsJson: '{}' },
  })

  async function load() {
    const { data, error: queryError } = await supabase.from('classification_settings').select('*').limit(1).single()
    if (queryError) setError('Classification settings could not be loaded.')
    else reset({ genuineMaxProbability: Number(data.genuine_max_probability), suspiciousMaxProbability: Number(data.suspicious_max_probability), ruleWeightsJson: JSON.stringify(data.rule_weights, null, 2) })
    setLoading(false)
  }
  useEffect(() => { void load() }, [])

  async function save(values: ClassificationSettingsForm) {
    const { error: rpcError } = await supabase.rpc('update_classification_settings', {
      target_genuine_max: values.genuineMaxProbability,
      target_suspicious_max: values.suspiciousMaxProbability,
      target_rule_weights: JSON.parse(values.ruleWeightsJson),
    })
    if (rpcError) setError(rpcError.message)
    else { setError(''); toast.success('Classification settings saved and audited.'); await load() }
  }

  return <section className="page narrow">
    <div className="page-title"><p className="eyebrow">Deterministic classifier</p><h1>Classification settings</h1><p>Changes apply to future analyses and are recorded in the system audit log.</p></div>
    <AdminNav/>
    {loading ? <div className="center"><div className="loader"/></div> : <form className="panel form settings-form" onSubmit={handleSubmit(save)}>
      <div className="disclaimer"><Settings2/><div><b>Labels are derived only from the weighted rule score.</b><p>Groq remains explanation-only and cannot use these settings to change a stored probability.</p></div></div>
      <div className="editor-grid"><label>Genuine maximum probability<input type="number" min="0" max="98" {...register('genuineMaxProbability', { valueAsNumber: true })}/>{errors.genuineMaxProbability && <span className="field-error">{errors.genuineMaxProbability.message}</span>}</label><label>Suspicious maximum probability<input type="number" min="1" max="99" {...register('suspiciousMaxProbability', { valueAsNumber: true })}/>{errors.suspiciousMaxProbability && <span className="field-error">{errors.suspiciousMaxProbability.message}</span>}</label></div>
      <div className="threshold-preview"><span>Genuine <b>0–{watch('genuineMaxProbability')}</b></span><span>Suspicious <b>{watch('genuineMaxProbability') + 1}–{watch('suspiciousMaxProbability')}</b></span><span>Likely Fake <b>{watch('suspiciousMaxProbability') + 1}–100</b></span></div>
      <label>Rule weights JSON<textarea className="code-input" rows={22} spellCheck={false} {...register('ruleWeightsJson')}/>{errors.ruleWeightsJson && <span className="field-error">{errors.ruleWeightsJson.message}</span>}</label>
      {error && <div className="error">{error}</div>}
      <button className="button" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Save audited settings'}</button>
    </form>}
  </section>
}
