import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../data/providers.dart';
import 'invite_link.dart';

/// Signed in but not in a house yet: join one (invite code) or create one.
class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});

  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _code = TextEditingController(text: pendingInviteCode() ?? '');
  final _houseName = TextEditingController();
  late bool _joining = pendingInviteCode() != null;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _code.dispose();
    _houseName.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final houses = ref.read(houseRepositoryProvider);
    try {
      _joining
          ? await houses.joinHouse(inviteCode: _code.text, displayName: _name.text)
          : await houses.createHouse(name: _houseName.text, displayName: _name.text);
      // houseIdProvider updates in realtime and the app moves on by itself.
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String? _required(String? v, String what) => (v == null || v.trim().isEmpty) ? 'Enter $what' : null;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Set up your house'),
        actions: [
          TextButton(onPressed: () => ref.read(authRepositoryProvider).signOut(), child: const Text('Sign out')),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: Form(
                key: _form,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SegmentedButton<bool>(
                      segments: const [
                        ButtonSegment(value: true, label: Text('Join a house'), icon: Icon(Icons.group_add_outlined)),
                        ButtonSegment(value: false, label: Text('Create one'), icon: Icon(Icons.add_home_outlined)),
                      ],
                      selected: {_joining},
                      onSelectionChanged: _busy ? null : (s) => setState(() => _joining = s.first),
                    ),
                    const SizedBox(height: 24),
                    TextFormField(
                      controller: _name,
                      autofillHints: const [AutofillHints.givenName],
                      decoration: const InputDecoration(
                          labelText: 'Your name', helperText: 'What housemates see', border: OutlineInputBorder()),
                      validator: (v) => _required(v, 'your name'),
                    ),
                    const SizedBox(height: 12),
                    if (_joining)
                      TextFormField(
                        controller: _code,
                        textCapitalization: TextCapitalization.characters,
                        decoration: const InputDecoration(
                            labelText: 'Invite code', helperText: 'From the invite link the Manager shared', border: OutlineInputBorder()),
                        validator: (v) => _required(v, 'the invite code'),
                      )
                    else
                      TextFormField(
                        controller: _houseName,
                        decoration: const InputDecoration(
                            labelText: 'House name', helperText: "You'll be the Manager", border: OutlineInputBorder()),
                        validator: (v) => _required(v, 'a house name'),
                      ),
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                    ],
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _busy ? null : _submit,
                      child: Text(_busy ? 'Please wait…' : (_joining ? 'Join house' : 'Create house')),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
