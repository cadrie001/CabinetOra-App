import 'package:flutter/material.dart';

import '../state/app_state.dart';
import '../theme/cabinetora_theme.dart';
import '../widgets/brand_logo.dart';

class AuthScreen extends StatefulWidget {
  final CabinetoraAppState appState;

  const AuthScreen({super.key, required this.appState});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _formKey = GlobalKey<FormState>();
  bool _isRegister = false;
  bool _obscurePassword = true;
  String _accountType = 'individual';

  final _fullNameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _orgCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();

  String? _errorText;
  String? _infoText;

  @override
  void dispose() {
    _fullNameCtrl.dispose();
    _phoneCtrl.dispose();
    _orgCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _errorText = null;
      _infoText = null;
    });
    try {
      if (_isRegister) {
        await widget.appState.registerClient(
          fullName: _fullNameCtrl.text,
          email: _emailCtrl.text,
          password: _passwordCtrl.text,
          phone: _phoneCtrl.text,
          accountType: _accountType,
          organisationName: _orgCtrl.text,
        );
      } else {
        await widget.appState.loginWithEmail(
          _emailCtrl.text,
          _passwordCtrl.text,
        );
      }
    } catch (err) {
      setState(() {
        _errorText = err.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _googleSignIn() async {
    setState(() {
      _errorText = null;
      _infoText = null;
    });
    try {
      await widget.appState.loginWithGoogle();
    } catch (err) {
      setState(() {
        _errorText = err.toString();
      });
    }
  }

  Future<void> _resetPassword() async {
    final email = _emailCtrl.text.trim();
    if (email.isEmpty || !email.contains('@')) {
      setState(() => _errorText = 'Enter your email address first to reset password.');
      return;
    }
    setState(() => _errorText = null);
    try {
      await widget.appState.sendPasswordReset(email);
      setState(() => _infoText = 'Password reset link sent to $email.');
    } catch (err) {
      setState(() => _errorText = err.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = widget.appState.isBusy;

    return Scaffold(
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: Card(
              clipBehavior: Clip.antiAlias,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 24,
                      vertical: 22,
                    ),
                    decoration: const BoxDecoration(
                      color: CabinetoraColors.navy,
                      border: Border(
                        bottom: BorderSide(
                          color: CabinetoraColors.orange,
                          width: 3,
                        ),
                      ),
                    ),
                    child: Column(
                      children: [
                        const BrandLogo(compact: false, lightOnDark: true),
                        const SizedBox(height: 8),
                        Text(
                          'Cabinet Design & Manufacturing Client App',
                          style: TextStyle(
                            fontSize: 12.5,
                            color: Colors.white.withValues(alpha: 0.85),
                          ),
                        ),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.all(22),
                    child: Form(
                      key: _formKey,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (_errorText != null) ...[
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: Colors.red.shade50,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: Colors.red.shade200),
                              ),
                              child: Text(
                                _errorText!,
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Colors.red.shade800,
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                          ],
                          if (_infoText != null) ...[
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: Colors.blue.shade50,
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(color: Colors.blue.shade200),
                              ),
                              child: Text(
                                _infoText!,
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Colors.blue.shade900,
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                          ],
                          OutlinedButton.icon(
                            onPressed: busy ? null : _googleSignIn,
                            icon: const Icon(Icons.g_mobiledata_rounded, size: 24),
                            label: const Text('Continue with Google (Firebase Cloud)'),
                            style: OutlinedButton.styleFrom(
                              minimumSize: const Size.fromHeight(46),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                          ),
                          const Padding(
                            padding: EdgeInsets.symmetric(vertical: 14),
                            child: Row(
                              children: [
                                Expanded(child: Divider()),
                                Padding(
                                  padding: EdgeInsets.symmetric(horizontal: 10),
                                  child: Text(
                                    'OR EMAIL ACCOUNT',
                                    style: TextStyle(
                                      fontSize: 10.5,
                                      fontWeight: FontWeight.w700,
                                      letterSpacing: 0.9,
                                    ),
                                  ),
                                ),
                                Expanded(child: Divider()),
                              ],
                            ),
                          ),
                          SegmentedButton<bool>(
                            segments: const [
                              ButtonSegment(value: false, label: Text('Sign In')),
                              ButtonSegment(value: true, label: Text('Create Account')),
                            ],
                            selected: {_isRegister},
                            onSelectionChanged: (set) {
                              setState(() {
                                _isRegister = set.first;
                                _errorText = null;
                              });
                            },
                          ),
                          const SizedBox(height: 14),
                          if (_isRegister) ...[
                            SegmentedButton<String>(
                              segments: const [
                                ButtonSegment(
                                  value: 'individual',
                                  label: Text('Individual'),
                                ),
                                ButtonSegment(
                                  value: 'company',
                                  label: Text('Company'),
                                ),
                              ],
                              selected: {_accountType},
                              onSelectionChanged: (set) {
                                setState(() => _accountType = set.first);
                              },
                            ),
                            const SizedBox(height: 12),
                            TextFormField(
                              controller: _fullNameCtrl,
                              decoration: const InputDecoration(
                                labelText: 'Full Name',
                                prefixIcon: Icon(Icons.person_outline),
                              ),
                              validator: (v) =>
                                  (v == null || v.trim().isEmpty) ? 'Required' : null,
                            ),
                            const SizedBox(height: 10),
                            TextFormField(
                              controller: _phoneCtrl,
                              keyboardType: TextInputType.phone,
                              decoration: const InputDecoration(
                                labelText: 'Phone Number',
                                prefixIcon: Icon(Icons.phone_outlined),
                              ),
                            ),
                            if (_accountType == 'company') ...[
                              const SizedBox(height: 10),
                              TextFormField(
                                controller: _orgCtrl,
                                decoration: const InputDecoration(
                                  labelText: 'Workshop / Company Name',
                                  prefixIcon: Icon(Icons.business_outlined),
                                ),
                              ),
                            ],
                            const SizedBox(height: 10),
                          ],
                          TextFormField(
                            controller: _emailCtrl,
                            keyboardType: TextInputType.emailAddress,
                            decoration: const InputDecoration(
                              labelText: 'Email Address',
                              prefixIcon: Icon(Icons.mail_outline),
                            ),
                            validator: (v) =>
                                (v == null || !v.contains('@')) ? 'Valid email required' : null,
                          ),
                          const SizedBox(height: 10),
                          TextFormField(
                            controller: _passwordCtrl,
                            obscureText: _obscurePassword,
                            decoration: InputDecoration(
                              labelText: 'Password',
                              prefixIcon: const Icon(Icons.lock_outline),
                              suffixIcon: IconButton(
                                icon: Icon(
                                  _obscurePassword
                                      ? Icons.visibility_outlined
                                      : Icons.visibility_off_outlined,
                                ),
                                onPressed: () => setState(
                                  () => _obscurePassword = !_obscurePassword,
                                ),
                              ),
                            ),
                            validator: (v) => (v == null || v.length < 6)
                                ? 'Minimum 6 characters'
                                : null,
                          ),
                          if (!_isRegister)
                            Align(
                              alignment: Alignment.centerRight,
                              child: TextButton(
                                onPressed: busy ? null : _resetPassword,
                                child: const Text('Forgot password?'),
                              ),
                            )
                          else
                            const SizedBox(height: 14),
                          FilledButton(
                            onPressed: busy ? null : _submit,
                            style: FilledButton.styleFrom(
                              backgroundColor: CabinetoraColors.navy,
                              minimumSize: const Size.fromHeight(48),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(12),
                              ),
                            ),
                            child: Text(
                              busy
                                  ? 'Please wait...'
                                  : (_isRegister
                                      ? 'Create Client Account'
                                      : 'Sign In to Workspace'),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
