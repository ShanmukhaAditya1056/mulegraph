import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Alert, Box, Typography, Grid, Button, TextField, alpha,
} from '@mui/material';
import { FileCheck, Download, Upload, AlertCircle, CheckCircle, Clock, CloudOff } from 'lucide-react';
import { tokens, fonts, monoText } from '../theme';
import { PageHeader, Panel, Tag } from '../components/ui';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { API_ORIGIN } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { CASE_WORKERS, hasRole } from '../lib/roles';

type Registered = { id: number; file_url: string; sha256_hash: string; status: 'registered' | 'verified' | 'disputed'; uploaded_at: string; registered_by_name: string | null; verified_by_name: string | null; verified_at: string | null };

const STAMPS = {
  pending: { color: tokens.muted, Icon: Clock, title: 'Not checked yet', detail: 'Choose a file, then check whether its SHA-256 hash is registered as evidence. The file never leaves this browser.' },
  match: { color: tokens.verdigris, Icon: CheckCircle, title: 'Match', detail: 'This file is identical to one registered as evidence, so it has not changed since then. That does not prove its content is genuine.' },
  'no-match': { color: tokens.seal, Icon: AlertCircle, title: 'No match', detail: 'No evidence in your organisation has this SHA-256 hash. The file may have been altered, or it was never registered.' },
  error: { color: tokens.ochre, Icon: CloudOff, title: 'Could not check', detail: "The evidence store didn't answer, so this says nothing about the file. Try again." },
};

const EvidenceVerification: React.FC = () => {
  const [searchParams] = useSearchParams();
  const caseId = searchParams.get('case');
  
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [hash, setHash] = useState<string>('');
  const [checked, setChecked] = useState<{ hash: string; result: keyof typeof STAMPS } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The case's own evidence: who registered each file and who checked it.
  const canWork = hasRole(useAuth().profile, CASE_WORKERS);
  const [caseKey, setCaseKey] = useState<number | null>(null);
  const [items, setItems] = useState<Registered[]>([]);
  const [caseError, setCaseError] = useState<string | null>(null);
  const loadItems = useCallback(async () => {
    if (!caseId) return;
    try {
      const c = await axios.get(`${API_ORIGIN}/api/incidents/${encodeURIComponent(caseId)}`, { withCredentials: true });
      setCaseKey(c.data.id);
      const list = await axios.get(`${API_ORIGIN}/api/evidence`, { params: { incident_id: c.data.id }, withCredentials: true });
      setItems(list.data);
      setCaseError(null);
    } catch {
      setCaseError('No such case in your organisation, or the evidence could not be loaded.');
    }
  }, [caseId]);
  useEffect(() => { loadItems(); }, [loadItems]);
  const custody = async (call: () => Promise<unknown>) => {
    try { await call(); await loadItems(); setCaseError(null); } catch (e: any) { setCaseError(e?.response?.data?.error ?? 'That did not work. Try again.'); }
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFile = event.target.files?.[0];
    if (!uploadedFile) return;
    
    setFile(uploadedFile);
    setHash('');
    
    // Create preview
    const objectUrl = URL.createObjectURL(uploadedFile);
    setPreview(objectUrl);

    // Compute real SHA-256 hash of the file
    try {
      const arrayBuffer = await uploadedFile.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
      setHash(hashHex);
    } catch (err) {
      console.error('Failed to hash file', err);
      setHash('Error computing hash');
    }
  };

  // A match only when the API holds evidence with exactly this SHA-256. A failed request says nothing about the file.
  const handleVerify = async () => {
    try {
      const res = await axios.get(`${API_ORIGIN}/api/evidence/verify`, { params: { sha256: hash }, withCredentials: true });
      setChecked({ hash, result: res.data.match ? 'match' : 'no-match' });
    } catch {
      setChecked({ hash, result: 'error' });
    }
  };

  // A slow reply for an earlier file must not be shown against the current one.
  const result = hash && checked?.hash === hash ? checked.result : 'pending';
  // The result reads like a stamp on the document: verdigris when it matches, seal red when it doesn't, ochre when unknown.
  const { color: stampColor, Icon: StampIcon, title, detail } = STAMPS[result];

  return (
    <Box>
      <PageHeader
        title="Evidence verification"
        description="Check whether a file is exactly the one that was registered as evidence."
        actions={caseId && <Tag testId="evidence-case-chip" tone="thread">{`Case: ${caseId}`}</Tag>}
      />

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Panel
            title="Selected file"
            actions={
              <>
                <input data-testid="evidence-file-input" type="file" hidden ref={fileInputRef} accept="image/*" onChange={handleFileUpload} />
                <Button data-testid="evidence-upload-button" variant="contained" size="small" startIcon={<Upload size={15} />} onClick={() => fileInputRef.current?.click()}>Upload File</Button>
                {preview && <Button data-testid="evidence-download-button" variant="outlined" size="small" startIcon={<Download size={15} />} onClick={() => window.open(preview)}>Open original</Button>}
              </>
            }
            sx={{ height: { md: 600 } }}
            bodySx={{ display: 'flex', flexDirection: 'column' }}
          >
            <Box data-testid="evidence-image-area" sx={{
              flexGrow: 1,
              minHeight: 360,
              bgcolor: tokens.paper,
              borderRadius: 1,
              border: `1px dashed ${tokens.edge}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              position: 'relative'
            }}>
              {preview ? (
                <img data-testid="evidence-image-preview" src={preview} alt="Evidence Preview" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              ) : (
                <Box data-testid="evidence-image-empty" sx={{ textAlign: 'center', color: 'text.secondary', px: 3 }}>
                  <FileCheck size={40} style={{ marginBottom: 12, opacity: 0.5 }} />
                  <Typography variant="subtitle2" sx={{ color: tokens.ink }}>No file chosen</Typography>
                  <Typography variant="caption" component="div">Choose an image to check.</Typography>
                </Box>
              )}
            </Box>
          </Panel>
        </Grid>

        <Grid size={{ xs: 12, md: 5 }}>
          <Panel title="Integrity check" sx={{ height: { md: 600 } }} bodySx={{ display: 'flex', flexDirection: 'column' }}>
            <Box
              sx={{
                p: 2.25,
                mb: 3,
                borderRadius: 1,
                border: `2px solid ${stampColor}`,
                bgcolor: alpha(stampColor, 0.05),
                position: 'relative',
                transition: 'border-color 200ms, background-color 200ms',
                // A second inner rule, like the double border of a rubber stamp
                '&::after': { content: '""', position: 'absolute', inset: 3, border: `1px solid ${alpha(stampColor, 0.35)}`, borderRadius: '2px', pointerEvents: 'none' },
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 0.75 }}>
                <StampIcon size={20} color={stampColor} />
                <Typography data-testid="evidence-status" sx={{ fontFamily: fonts.display, fontWeight: 700, fontSize: '1.125rem', color: stampColor }}>
                  {title}
                </Typography>
              </Box>
              <Typography data-testid="evidence-status-detail" variant="body2" sx={{ color: 'text.secondary' }}>
                {detail}
              </Typography>
            </Box>

            <Typography variant="subtitle2" component="label" htmlFor="evidence-hash" sx={{ mb: 0.75 }}>SHA-256 Hash</Typography>
            <TextField
              id="evidence-hash"
              fullWidth
              size="small"
              value={hash || 'N/A'}
              slotProps={{ htmlInput: { 'data-testid': 'evidence-hash' }, input: { readOnly: true, sx: { ...monoText, fontSize: '0.75rem', color: hash ? tokens.ink : tokens.muted, bgcolor: tokens.paper } } }}
              sx={{ mb: 3 }}
            />

            <Typography variant="subtitle2" sx={{ mb: 1 }}>File details</Typography>
            {([
              ['File Name', 'evidence-file-name', file ? file.name : 'N/A'],
              ['File Size', 'evidence-file-size', file ? (file.size / 1024).toFixed(2) + ' KB' : 'N/A'],
              ['Last Modified', 'evidence-reported-date', file ? new Date(file.lastModified).toLocaleString() : 'N/A'],
            ] as const).map(([label, id, value]) => (
              <Box key={id} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1, borderBottom: `1px solid ${tokens.rule}` }}>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>{label}</Typography>
                <Typography data-testid={id} variant="body2" sx={{ fontWeight: 600, textAlign: 'right', wordBreak: 'break-all' }}>{value}</Typography>
              </Box>
            ))}

            <Box sx={{ display: 'flex', gap: 1.5, mt: 'auto', pt: 3 }}>
              <Button data-testid="evidence-verify-button" fullWidth variant="contained" sx={{ py: 1.25 }} disabled={!/^[0-9a-f]{64}$/.test(hash)} onClick={handleVerify}>
                Check file
              </Button>
            </Box>
          </Panel>
        </Grid>
      </Grid>

      {caseId && (
        <Panel title={`Evidence on ${caseId}`} description="A file is registered by one person and checked by another. A match proves the file is unchanged since registration, not that it is genuine." sx={{ mt: 2.5 }} bodySx={{ pt: 2 }}>
          {caseError && <Alert data-testid="evidence-case-error" severity="error" sx={{ mb: 2 }}>{caseError}</Alert>}
          {canWork && caseKey !== null && (
            <Button data-testid="evidence-register-button" variant="contained" size="small" sx={{ mb: 2 }} disabled={!file || !/^[0-9a-f]{64}$/.test(hash)}
              onClick={() => custody(() => axios.post(`${API_ORIGIN}/api/evidence`, { incident_id: caseKey, file_url: file!.name, file_type: file!.type || undefined, sha256_hash: hash }, { withCredentials: true }))}>
              Register the chosen file to this case
            </Button>
          )}
          {items.length === 0 && !caseError && <Typography data-testid="evidence-case-empty" variant="body2" color="text.secondary">Nothing registered on this case yet.</Typography>}
          {items.map((e) => (
            <Box key={e.id} data-testid={`evidence-item-${e.id}`} sx={{ display: 'flex', gap: 2, py: 1.25, borderTop: `1px solid ${tokens.rule}`, alignItems: 'center', flexWrap: 'wrap' }}>
              <Box sx={{ flex: 1, minWidth: 240 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{e.file_url}</Typography>
                <Typography variant="caption" sx={{ ...monoText, color: 'text.secondary', wordBreak: 'break-all' }}>{e.sha256_hash}</Typography>
                <Typography variant="caption" component="div" color="text.secondary">
                  Registered by {e.registered_by_name ?? 'unknown'} on {new Date(e.uploaded_at).toLocaleString()}
                  {e.verified_by_name ? `; ${e.status} by ${e.verified_by_name}` : ''}
                </Typography>
              </Box>
              <Tag testId={`evidence-item-status-${e.id}`} tone={e.status === 'verified' ? 'verdigris' : e.status === 'disputed' ? 'seal' : 'ink'}>{e.status}</Tag>
              {canWork && e.status === 'registered' && (
                <>
                  <Button size="small" variant="outlined" data-testid={`evidence-item-verify-${e.id}`} onClick={() => custody(() => axios.post(`${API_ORIGIN}/api/evidence/${e.id}/verify`, {}, { withCredentials: true }))}>Verify</Button>
                  <Button size="small" variant="outlined" data-testid={`evidence-item-dispute-${e.id}`} onClick={() => custody(() => axios.post(`${API_ORIGIN}/api/evidence/${e.id}/dispute`, {}, { withCredentials: true }))}>Dispute</Button>
                </>
              )}
            </Box>
          ))}
        </Panel>
      )}
    </Box>
  );
};

export default EvidenceVerification;
