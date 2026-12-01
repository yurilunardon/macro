#!/usr/bin/env python3
"""
Builds "Fuel Salute", the shortcut that reads Apple Health and hands it to Fuel (unsigned).

    python3 shortcuts/make_fuel_salute.py <bundle id as SideStore installed Fuel> <team id> [out]

Each block finds one kind of Health sample over the last day(s), writes one line per sample,
"kind|start|end|value" with ISO 8601 dates, and adds it to the variable "Fuel"; at the end the
lines go to Fuel in one call ("Invia dati di Salute a Fuel", Dato = Altro). See
src/lib/health.ts (splitByKind, parseHealthSamples) for how the app reads them.

The Health picker labels follow the observed English ones (Steps, Sleep, Active Calories,
Walking + Running Distance, Exercise Minutes); the others are the Health app's names and may need
picking again on the phone if Shortcuts shows the Type empty.
Sign on a Mac signed into iCloud:  shortcuts sign -m anyone -i FuelSalute.shortcut -o "Fuel Salute.shortcut"
"""
import plistlib
import sys
import uuid

OBJ = '￼'
DAYS = 16384  # NSCalendarUnit for days, as Shortcuts stores "is in the last N days"

# (Find Health Samples picker label, Fuel kind, days back)
KINDS = [
    ('Heart Rate', 'heart_rate', 1),
    ('Active Calories', 'active_energy', 2),
    ('Resting Calories', 'resting_energy', 2),
    ('Steps', 'steps', 2),
    ('Walking + Running Distance', 'distance', 2),
    ('Exercise Minutes', 'exercise_minutes', 2),
    ('Flights Climbed', 'flights', 2),
    ('Sleep', 'sleep', 2),
    ('Resting Heart Rate', 'resting_heart_rate', 3),
    ('Walking Heart Rate Average', 'walking_heart_rate', 3),
    ('Heart Rate Variability', 'hrv', 2),
    ('Blood Oxygen', 'oxygen', 2),
    ('Respiratory Rate', 'respiratory_rate', 2),
    ('Cardio Fitness', 'vo2max', 7),
    ('Wrist Temperature', 'wrist_temperature', 3),
]

ISO = {
    'Type': 'WFDateFormatVariableAggrandizement',
    'WFDateFormat': "yyyy-MM-dd'T'HH:mm:ssXXXXX",
    'WFDateFormatStyle': 'Custom',
    'WFISO8601IncludeTime': False,
}


def uid():
    return str(uuid.uuid4()).upper()


def repeat_item(prop, date=False):
    agg = [{'PropertyName': prop, 'Type': 'WFPropertyVariableAggrandizement'}]
    if date:
        agg.append(dict(ISO))
    return {'Aggrandizements': agg, 'Type': 'Variable', 'VariableName': 'Repeat Item'}


def token_string(parts):
    """parts: list of str or attachment dicts -> WFTextTokenString."""
    text = ''
    attachments = {}
    for p in parts:
        if isinstance(p, str):
            text += p
        else:
            attachments[f'{{{len(text)}, 1}}'] = p
            text += OBJ
    return {'Value': {'attachmentsByRange': attachments, 'string': text}, 'WFSerializationType': 'WFTextTokenString'}


def find_block(label, kind, days):
    find_id = uid()
    group = uid()
    find = {
        'WFWorkflowActionIdentifier': 'is.workflow.actions.filter.health.quantity',
        'WFWorkflowActionParameters': {
            'UUID': find_id,
            'WFContentItemSortProperty': 'Start Date',
            'WFContentItemSortOrder': 'Oldest First',
            'WFContentItemLimitEnabled': False,
            'WFContentItemFilter': {
                'Value': {
                    'WFActionParameterFilterPrefix': 1,
                    'WFContentPredicateBoundedDate': False,
                    'WFActionParameterFilterTemplates': [
                        {
                            'Bounded': True, 'Operator': 4, 'Property': 'Type', 'Removable': False,
                            'Values': {'Enumeration': {'Value': label, 'WFSerializationType': 'WFStringSubstitutableState'}},
                        },
                        {
                            'Bounded': True, 'Operator': 1001, 'Property': 'Start Date', 'Removable': True,
                            'Values': {'Number': days, 'Unit': DAYS},
                        },
                    ],
                },
                'WFSerializationType': 'WFContentPredicateTableTemplate',
            },
        },
    }
    start = {
        'WFWorkflowActionIdentifier': 'is.workflow.actions.repeat.each',
        'WFWorkflowActionParameters': {
            'GroupingIdentifier': group,
            'WFControlFlowMode': 0,
            'WFInput': {
                'Value': {'OutputName': 'Health Samples', 'OutputUUID': find_id, 'Type': 'ActionOutput'},
                'WFSerializationType': 'WFTextTokenAttachment',
            },
        },
    }
    line_id = uid()
    line = {
        'WFWorkflowActionIdentifier': 'is.workflow.actions.gettext',
        'WFWorkflowActionParameters': {
            'UUID': line_id,
            'WFTextActionText': token_string([
                f'{kind}|', repeat_item('Start Date', True), '|', repeat_item('End Date', True), '|', repeat_item('Value'),
            ]),
        },
    }
    add = {
        'WFWorkflowActionIdentifier': 'is.workflow.actions.appendvariable',
        'WFWorkflowActionParameters': {
            'WFVariableName': 'Fuel',
            'WFInput': {
                'Value': {'OutputName': 'Text', 'OutputUUID': line_id, 'Type': 'ActionOutput'},
                'WFSerializationType': 'WFTextTokenAttachment',
            },
        },
    }
    note = {
        'WFWorkflowActionIdentifier': 'is.workflow.actions.comment',
        'WFWorkflowActionParameters': {'WFCommentActionText': f'{label}: one line per sample, "{kind}|start|end|value", added to Fuel.'},
    }
    end = {
        'WFWorkflowActionIdentifier': 'is.workflow.actions.repeat.each',
        'WFWorkflowActionParameters': {'GroupingIdentifier': group, 'UUID': uid(), 'WFControlFlowMode': 2},
    }
    return [find, note, start, line, add, end]


def build(bundle, team):
    actions = [{
        'WFWorkflowActionIdentifier': 'is.workflow.actions.comment',
        'WFWorkflowActionParameters': {'WFCommentActionText': 'Fuel Salute: reads Apple Health and sends it to Fuel. Run by the automations after a Watch workout, in the morning and in the evening. If a Find Health Samples shows an empty Type, pick it again.'},
    }]
    for label, kind, days in KINDS:
        actions += find_block(label, kind, days)
    combine_id = uid()
    actions.append({
        'WFWorkflowActionIdentifier': 'is.workflow.actions.text.combine',
        'WFWorkflowActionParameters': {
            'UUID': combine_id,
            'WFTextSeparator': 'New Lines',
            'text': {'Value': {'Type': 'Variable', 'VariableName': 'Fuel'}, 'WFSerializationType': 'WFTextTokenAttachment'},
        },
    })
    actions.append({
        'WFWorkflowActionIdentifier': f'{bundle}.SendHealthToFuel',
        'WFWorkflowActionParameters': {
            'AppIntentDescriptor': {
                'AppIntentIdentifier': 'SendHealthToFuel',
                'BundleIdentifier': bundle,
                'Name': 'Fuel',
                'TeamIdentifier': team,
            },
            'UUID': uid(),
            'kind': 'other',
            'samples': token_string([{'OutputName': 'Combined Text', 'OutputUUID': combine_id, 'Type': 'ActionOutput'}]),
        },
    })
    return {
        'WFQuickActionSurfaces': [],
        'WFWorkflowActions': actions,
        'WFWorkflowClientVersion': '2607.0.2',
        'WFWorkflowHasOutputFallback': False,
        'WFWorkflowHasShortcutInputVariables': False,
        'WFWorkflowIcon': {'WFWorkflowIconGlyphNumber': 59446, 'WFWorkflowIconStartColor': 4282601983},
        'WFWorkflowImportQuestions': [],
        'WFWorkflowInputContentItemClasses': [],
        'WFWorkflowMinimumClientVersion': 900,
        'WFWorkflowMinimumClientVersionString': '900',
        'WFWorkflowOutputContentItemClasses': [],
        'WFWorkflowTypes': [],
    }


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    out = sys.argv[3] if len(sys.argv) > 3 else 'FuelSalute.shortcut'
    with open(out, 'wb') as f:
        plistlib.dump(build(sys.argv[1], sys.argv[2]), f, fmt=plistlib.FMT_BINARY)
    print(out)
