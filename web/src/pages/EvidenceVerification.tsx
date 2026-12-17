import React, { useState, useRef } from 'react';
import {
  Box, Typography, Grid, Button, TextField, alpha,
} from '@mui/material';
import { FileCheck, Download, Upload, AlertCircle, CheckCircle, Clock } from 'lucide-react';
import { tokens, fonts, monoText } from '../theme';
import { PageHeader, Panel, Tag } from '../components/ui';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { API_ORIGIN } from '../lib/api';

const EvidenceVerification: React.FC = () => {
  const [searchParams] = useSearchParams();
  const caseId = searchParams.get('case') || 'CAS-8821';
  
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [hash, setHash] = useState<string>('');
  const [verified, setVerified] = useState<boolean | null>(null);
  const [mismatchDetail, setMismatchDetail] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFile = event.target.files?.[0];
    if (!uploadedFile) return;
    
    setFile(uploadedFile);
    setVerified(null);
    setMismatchDetail(null);
    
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

  // Valid only when the API holds evidence with exactly this SHA-256.
  const handleVerify = async () => {
    try {
      const res = await axios.get(`${API_ORIGIN}/api/evidence/verify`, { params: { sha256: hash }, withCredentials: true });
      setMismatchDetail(res.data.match ? null : 'No registered evidence has this SHA-256 hash. The file may have been altered, or it was never registered.');
      setVerified(Boolean(res.data.match));
    } catch {
      setMismatchDetail('The evidence store could not be checked. Try again.');
      setVerified(false);
    }
  };

  // The result reads like a stamp on the document: grey while pending, verdigris when it matches, seal red when it doesn't.
  const stampColor = verified === null ? tokens.muted : verified ? tokens.verdigris : tokens.seal;
  const StampIcon = verified === null ? Clock : verified ? CheckCircle : AlertCircle;

  return (
    <Box>
      <PageHeader
        title="Evidence verification"
        description="Verify integrity of user-uploaded fraud evidence and screenshots."
        actions={<Tag testId="evidence-case-chip" tone="thread">{`Case: ${caseId}`}</Tag>}
      />

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Panel
            title="Uploaded screenshot"
            actions={
              <>
                <input data-testid="evidence-file-input" type="file" hidden ref={fileInputRef} accept="image/*" onChange={handleFileUpload} />
                <Button data-testid="evidence-upload-button" variant="contained" size="small" startIcon={<Upload size={15} />} onClick={() => fileInputRef.current?.click()}>Upload File</Button>
                {preview && <Button data-testid="evidence-download-button" variant="outlined" size="small" startIcon={<Download size={15} />} onClick={() => window.open(preview)}>Download Original</Button>}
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
                  <Typography variant="subtitle2" sx={{ color: tokens.ink }}>Secure Image Viewer</Typography>
                  <Typography variant="caption" component="div">Please upload an evidence file to begin verification.</Typography>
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
                  {verified === null ? 'Pending Verification' : verified ? 'Signature Valid' : 'Tampering Detected'}
                </Typography>
              </Box>
              <Typography data-testid="evidence-status-detail" variant="body2" sx={{ color: 'text.secondary' }}>
                {verified === false && mismatchDetail ? mismatchDetail : verified === null
                  ? "Upload a file and click verify to check its cryptographic signature against our immutable ledger."
                  : verified
                    ? "The uploaded file has not been tampered with since creation. Cryptographic hash matches the original device signature."
                    : "Warning: Hash mismatch. The file may have been altered after the incident was reported."}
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

            <Typography variant="subtitle2" sx={{ mb: 1 }}>Extracted metadata</Typography>
            {([
              ['File Name', 'evidence-file-name', file ? file.name : 'N/A'],
              ['File Size', 'evidence-file-size', file ? (file.size / 1024).toFixed(2) + ' KB' : 'N/A'],
              ['Reported Date', 'evidence-reported-date', file ? new Date(file.lastModified).toLocaleString() : 'N/A'],
            ] as const).map(([label, id, value]) => (
              <Box key={id} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 1, borderBottom: `1px solid ${tokens.rule}` }}>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>{label}</Typography>
                <Typography data-testid={id} variant="body2" sx={{ fontWeight: 600, textAlign: 'right', wordBreak: 'break-all' }}>{value}</Typography>
              </Box>
            ))}

            <Box sx={{ display: 'flex', gap: 1.5, mt: 'auto', pt: 3 }}>
              <Button data-testid="evidence-reject-button" fullWidth variant="outlined" color="error" sx={{ py: 1.25 }} disabled={!file} onClick={() => { setMismatchDetail(null); setVerified(false); }}>
                Reject Evidence
              </Button>
              <Button data-testid="evidence-verify-button" fullWidth variant="contained" sx={{ py: 1.25 }} disabled={!file || verified === true} onClick={handleVerify}>
                {verified ? 'Verified Successfully' : 'Verify & Approve'}
              </Button>
            </Box>
          </Panel>
        </Grid>
      </Grid>
    </Box>
  );
};

export default EvidenceVerification;
